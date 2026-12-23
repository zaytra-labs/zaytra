import type { SurfaceOperation } from "./types.js";
function normalizeLookupKey(raw: string): string {
  return raw.trim();
}

export function buildOperationLookup(
  operations: readonly SurfaceOperation[],
): Map<string, SurfaceOperation[]> {
  const lookup = new Map<string, SurfaceOperation[]>();
  const add = (key: string, operation: SurfaceOperation) => {
    const normalized = normalizeLookupKey(key);
    if (!normalized) {
      return;
    }
    const existing = lookup.get(normalized) ?? [];
    if (!existing.some((item) => item.id === operation.id)) {
      existing.push(operation);
      lookup.set(normalized, existing);
    }
  };

  const ids = new Set<string>();
  for (const operation of operations) {
    if (ids.has(operation.id)) {
      throw new Error("Duplicate operation ID: " + operation.id);
    }
    ids.add(operation.id);
    add(operation.id, operation);
    for (const alias of operation.aliases) {
      add(alias, operation);
    }
  }
  return lookup;
}

export function resolveOperationsForRef(
  ref: string,
  lookup: ReadonlyMap<string, SurfaceOperation[]>,
  preferredUnit?: string,
): SurfaceOperation[] {
  const matches = lookup.get(normalizeLookupKey(ref));
  if (!matches || matches.length === 0) {
    return [];
  }
  if (matches.length === 1) {
    return matches;
  }
  const exactId = matches.find((item) => item.id === ref);
  if (exactId) {
    return [exactId];
  }
  if (preferredUnit) {
    const unitScoped = matches.filter((item) => item.unitName === preferredUnit);
    if (unitScoped.length === 1) {
      return unitScoped;
    }
  }
  throw new Error("Ambiguous operation reference: " + ref + ". Use an explicit operation ID.");
}
