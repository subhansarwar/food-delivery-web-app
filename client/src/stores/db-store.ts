"use client";

import { create } from "zustand";
import { current, isDraft, produce, setAutoFreeze } from "immer";
import type { DbState } from "@/types/domain";
import { createSeed, SCHEMA_VERSION } from "@/data/seed";
import { kvDelete, kvGet, kvSet } from "@/lib/idb";
import { liveCtx, type Ctx } from "@/lib/domain/context";
import { deriveAlerts, mergeAlerts } from "@/lib/domain/alerts";
import { uuid } from "@/lib/ids";

const KEY = "db";
setAutoFreeze(true);

export type Command<T> = (db: DbState, ctx: Ctx) => T;

interface DbStore {
  db: DbState | null;
  status: "idle" | "loading" | "ready" | "error";
  error?: string;
  actor: string;
  init: () => Promise<void>;
  setActor: (name: string) => void;
  /**
   * Executes a business command atomically: it runs against an immer draft,
   * so if it throws nothing is applied. Mirrors a Postgres transaction / RPC.
   */
  run: <T>(cmd: Command<T>) => T;
  reset: () => Promise<void>;
  markNotifications: (ids: string[] | "all", read: boolean) => void;
}

function withAlerts(db: DbState): DbState {
  const notifications = mergeAlerts(db.notifications, deriveAlerts(db, new Date()), uuid);
  return { ...db, notifications };
}

/**
 * Coalescing write queue: every change is persisted immediately; if a write is
 * already in flight, only the latest snapshot is written after it completes.
 */
let pending: DbState | null = null;
let writing = false;
function scheduleSave(db: DbState) {
  pending = db;
  if (writing) return;
  writing = true;
  void (async () => {
    while (pending) {
      const next = pending;
      pending = null;
      await kvSet(KEY, next);
    }
    writing = false;
  })();
}

if (typeof window !== "undefined") {
  // Best-effort flush if the tab is hidden while a write is queued.
  window.addEventListener("pagehide", () => {
    const db = useDbStore.getState().db;
    if (pending && db) void kvSet(KEY, db);
  });
}

export const useDbStore = create<DbStore>()((set, get) => ({
  db: null,
  status: "idle",
  actor: "Demo user",
  async init() {
    if (get().status === "loading" || get().status === "ready") return;
    set({ status: "loading" });
    try {
      let db = await kvGet<DbState>(KEY);
      if (!db || db.schemaVersion !== SCHEMA_VERSION) {
        // Yield so the loading screen paints before the seed replay runs.
        await new Promise((r) => setTimeout(r, 30));
        db = createSeed(new Date());
        await kvSet(KEY, db);
      }
      // One-time rebrand of data saved before the product was renamed.
      if (db.settings.company.name === "Pyrex Distribution") {
        db = { ...db, settings: { ...db.settings, company: { ...db.settings.company, name: "Food Distributions", legalName: "Food Distributions Foodstuff Trading LLC (Demo)" } } };
        await kvSet(KEY, db);
      }
      set({ db: withAlerts(db), status: "ready" });
    } catch (e) {
      set({ status: "error", error: e instanceof Error ? e.message : String(e) });
    }
  },
  setActor(name) {
    set({ actor: name });
  },
  run(cmd) {
    const state = get().db;
    if (!state) throw new Error("Data is still loading");
    let result: unknown;
    const ctx = liveCtx(get().actor);
    const next = produce(state, (draft) => {
      const r = cmd(draft as DbState, ctx);
      result = isDraft(r) ? current(r as never) : r;
    });
    const withN = withAlerts(next);
    set({ db: withN });
    scheduleSave(withN);
    return result as ReturnType<typeof cmd>;
  },
  async reset() {
    set({ status: "loading" });
    await kvDelete(KEY);
    await new Promise((r) => setTimeout(r, 30));
    const db = createSeed(new Date());
    await kvSet(KEY, db);
    set({ db: withAlerts(db), status: "ready" });
  },
  markNotifications(ids, read) {
    const state = get().db;
    if (!state) return;
    const at = new Date().toISOString();
    const notifications = state.notifications.map((n) =>
      ids === "all" || ids.includes(n.id) ? { ...n, readAt: read ? n.readAt ?? at : undefined } : n,
    );
    const db = { ...state, notifications };
    set({ db });
    scheduleSave(db);
  },
}));

/** Selector hook over the loaded database. Only call beneath <DataGate>. */
export function useDb<T>(selector: (db: DbState) => T): T {
  return useDbStore((s) => selector(s.db as DbState));
}

export function getDb(): DbState {
  const db = useDbStore.getState().db;
  if (!db) throw new Error("Data is still loading");
  return db;
}
