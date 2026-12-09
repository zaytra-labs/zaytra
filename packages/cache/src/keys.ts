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
