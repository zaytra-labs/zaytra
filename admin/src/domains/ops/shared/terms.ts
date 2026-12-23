import type {
  OperationsMode,
  OpsOperationsLimit,
  OpsOperationsTerm,
  OpsOperationsTermInput,
} from "@/graphql/ops-types";

type Bounds = Pick<OpsOperationsLimit, "min" | "max" | "ceiling">;

/**
 * Why a numeric term would be rejected, as `packages/service-config/src/limits.ts` and the catalog
 * bounds decide: a hard term needs a whole value within `min`, `max` and the ceiling. `null` when it
 * is accepted.
 */
function termValueProblem(
  limit: Bounds,
  mode: OperationsMode | null | undefined,
  value: number | null | undefined,
): "required" | "range" | null {
  if (mode !== "HARD") {
    return null;
  }
  if (value === null || value === undefined) {
    return "required";
  }
  const max = Math.min(limit.max ?? Infinity, limit.ceiling ?? Infinity);
  if (!Number.isInteger(value) || value < (limit.min ?? 0) || value > max) {
    return "range";
  }
  return null;
}

/** What an operator edits of one limit: a mode with a value, or a switch for a gate. */
export type TermDraft = Partial<Pick<OpsOperationsTerm, "mode" | "value" | "enabled">>;

export type EditableLimit = Pick<
  OpsOperationsLimit,
  "key" | "kind" | "unit" | "modes" | "min" | "max" | "ceiling"
>;

/** Why the draft of a term would be rejected, or `null`. */
export function termProblem(limit: EditableLimit, term?: TermDraft | null) {
  return limit.kind === "GATE" ? null : termValueProblem(limit, term?.mode, term?.value);
}

export function termInput(
  { key, kind, unit }: Pick<OpsOperationsLimit, "key" | "kind" | "unit">,
  { mode, value, enabled }: TermDraft,
): OpsOperationsTermInput {
  return kind === "GATE"
    ? { key, kind, enabled: enabled ?? false }
    : { key, kind, unit, mode, value: mode === "UNLIMITED" ? null : value };
}
