import { create } from "zustand";
import { persist } from "zustand/middleware";

interface ShellState {
  collapsed: boolean;
  toggleCollapsed: () => void;
}

/** Sidebar width preference of this browser; all consoles share it. */
export const useShellStore = create<ShellState>()(
  persist(
    (set) => ({
      collapsed: false,
      toggleCollapsed: () => set((state) => ({ collapsed: !state.collapsed })),
    }),
    { name: "sidebar-state", partialize: ({ collapsed }) => ({ collapsed }) },
  ),
);
