"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

/**
 * DEMO session — the signed-in demo user and UI preferences. Mock role
 * switching changes what the UI shows; it is NOT an access-control boundary.
 */
interface SessionState {
  userId: string | null;
  sidebarCollapsed: boolean;
  signIn: (userId: string) => void;
  signOut: () => void;
  toggleSidebar: () => void;
}

export const useSession = create<SessionState>()(
  persist(
    (set) => ({
      userId: null,
      sidebarCollapsed: false,
      signIn: (userId) => set({ userId }),
      signOut: () => set({ userId: null }),
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
    }),
    {
      name: "pyrex-session",
      storage: createJSONStorage(() => {
        try {
          return localStorage;
        } catch {
          return sessionStorage;
        }
      }),
    },
  ),
);
