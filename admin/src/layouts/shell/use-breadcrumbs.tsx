"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { ShellCrumb } from "./types";

const PageCrumbsContext = createContext<readonly ShellCrumb[]>([]);
const SetPageCrumbsContext = createContext<((crumbs: readonly ShellCrumb[]) => void) | null>(null);

const NO_CRUMBS: readonly ShellCrumb[] = [];

export function PageCrumbsProvider({ children }: { children: ReactNode }) {
  const [crumbs, setCrumbs] = useState<readonly ShellCrumb[]>(NO_CRUMBS);
  return (
    <SetPageCrumbsContext.Provider value={setCrumbs}>
      <PageCrumbsContext.Provider value={crumbs}>{children}</PageCrumbsContext.Provider>
    </SetPageCrumbsContext.Provider>
  );
}

export function usePageCrumbs() {
  return useContext(PageCrumbsContext);
}

/**
 * Adds the crumbs of a page below its sidebar item, for example the record name. The shell builds
 * the crumbs above it from the navigation. A crumb without a label (not loaded yet) is skipped.
 */
export function useBreadcrumbs(crumbs: readonly { label?: string | null; href?: string }[]) {
  const setCrumbs = useContext(SetPageCrumbsContext);
  // The array is new on every render; its content decides whether the crumbs changed.
  const content = JSON.stringify(crumbs.filter((crumb) => crumb.label));
  useEffect(() => {
    if (!setCrumbs) {
      return;
    }
    setCrumbs(JSON.parse(content) as ShellCrumb[]);
    return () => setCrumbs(NO_CRUMBS);
  }, [content, setCrumbs]);
}
