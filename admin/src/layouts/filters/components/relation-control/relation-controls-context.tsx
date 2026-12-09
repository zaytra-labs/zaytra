"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { RelationControlComponent } from "../../core/types";

export type RelationControls = Readonly<Record<string, RelationControlComponent>>;

const RelationControlsContext = createContext<RelationControls>({});

/** Controls for picking related entities for Relation-type filters, by schema `entity`. */
export function RelationControlsProvider({
  controls,
  children,
}: {
  controls: RelationControls;
  children: ReactNode;
}) {
  return (
    <RelationControlsContext.Provider value={controls}>{children}</RelationControlsContext.Provider>
  );
}

export function useRelationControl(entity: string): RelationControlComponent | undefined {
  return useContext(RelationControlsContext)[entity];
}
