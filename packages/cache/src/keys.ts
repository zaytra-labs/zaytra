import type { CachedQuery } from "./types.js";
import { createHash } from "node:crypto";
export function canonicalJson(value: unknown): string {
  const visit = (v: unknown): unknown => {
    if (v === undefined) {
      return null;
    }
    if (v === null || typeof v !== "object") {
      return v;
    }
    if (v instanceof Date) {
      return { $date: v.toISOString() };
    }
    if (Array.isArray(v)) {
      return v.map(visit);
    }
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, visit((v as Record<string, unknown>)[k])]),
    );
  };
  return JSON.stringify(visit(value), (_k, v) =>
    typeof v === "bigint" ? { $bigint: String(v) } : v,
  );
}
export const argsHash = (args: unknown) =>
  createHash("sha256").update(canonicalJson(args)).digest("base64url").slice(0, 22);

export function queryKeyFor<A, C extends object>(
  def: CachedQuery<A, C>,
  context: Readonly<Partial<C>>,
  args: A,
) {
  let scope: unknown = null;
  if (def.scope !== "global") {
    const id = context[def.scope];
    if (id == null || id === "") {
      throw new Error("CACHE_SCOPE_REQUIRED");
    }
    scope = [def.scope, id];
  }
  const vary = def.vary.map((k) => {
    if (context[k] == null || context[k] === "") {
      throw new Error(`CACHE_VARY_REQUIRED:${k}`);
    }
    return [k, context[k]];
  });
  return `${def.service}:${def.name}:v${def.version}:${argsHash([scope, vary, args])}`;
}
