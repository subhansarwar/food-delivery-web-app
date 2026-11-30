import type { DbState } from "@/types/domain";
import type { Ctx } from "@/lib/domain/context";

/**
 * Data gateway contract. The demo uses `LocalGateway` (browser snapshot +
 * immer transactions). A production build swaps in `SupabaseGateway`, where
 * every command maps to a Postgres function (RPC) executed in one database
 * transaction with row-level security applied — see supabase/migrations.
 */
export interface DataGateway {
  readonly kind: "local" | "supabase";
  /** Executes an atomic business command and resolves with its result. */
  execute<T>(command: NamedCommand<T>): Promise<T>;
}

/**
 * A command carries the RPC name the backend exposes plus the local
 * implementation used by the demo. Keeping both side by side makes the
 * contract explicit at every call site.
 */
export interface NamedCommand<T> {
  rpc: string;
  args?: Record<string, unknown>;
  local: (db: DbState, ctx: Ctx) => T;
}

/** Read-side repository shape each entity exposes. */
export interface Repository<T extends { id: string }> {
  list(): Promise<T[]>;
  get(id: string): Promise<T | undefined>;
  where(predicate: (row: T) => boolean): Promise<T[]>;
}
