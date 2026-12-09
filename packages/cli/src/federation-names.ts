import type { ProjectUnitKind } from "./project-units.js";

export type SubgraphSurface = "admin";
export const subgraphSurfaces: SubgraphSurface[] = ["admin"];

/**
 * Subgraph name in the supergraph.
 *
 * Schema composition and deployment endpoint generation must build this name the same way:
 * the gateway looks up the endpoint by the name from `join__graph`, and a mismatch would only surface at
 * container startup.
 */
export function subgraphName(
  unit: { kind: ProjectUnitKind; name: string },
  surface: SubgraphSurface,
): string {
  return `${unit.kind === "app" ? `apps-${unit.name}` : unit.name}-${surface}`;
}
