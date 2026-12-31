import { isDeepStrictEqual } from "node:util";
import { instantSchema } from "@zaytra/drizzle-query/validation";
import { fromEpochMilliseconds } from "@zaytra/drizzle-query/time";
import { z } from "zod";

const amount = z.number().int().nonnegative();
const unit = z.enum(["count", "bytes"]);
const mode = z.enum(["HARD", "UNLIMITED"]);
const gauge = z
  .strictObject({
    kind: z.literal("GAUGE"),
    unit,
    mode,
    value: amount.nullable(),
  })
  .refine((t) => (t.mode === "HARD") === (t.value !== null));
const maximum = z.strictObject({
  kind: z.literal("MAX"),
  unit,
  mode: z.literal("HARD"),
  value: amount,
});
const gate = z.strictObject({ kind: z.literal("GATE"), value: z.boolean() });
export const termSchema = z.discriminatedUnion("kind", [gauge, maximum, gate]);
export type GaugeTerm = z.infer<typeof gauge>;
export type MaxTerm = z.infer<typeof maximum>;
export type GateTerm = z.infer<typeof gate>;
export type LimitTerm = z.infer<typeof termSchema>;

const common = {
  key: z.string().regex(/^[a-z][a-z0-9-]*\.[a-zA-Z][\w.]*$/),
  scope: z.enum(["instance", "organization", "project"]),
  checkedAt: z.string().min(1),
  capabilityStatus: z.enum(["AVAILABLE", "UNAVAILABLE"]),
};
const numeric = { ...common, unit, min: amount, max: amount };
const declarations = z.discriminatedUnion("kind", [
  z.strictObject({
    ...numeric,
    kind: z.literal("GAUGE"),
    countedAs: z.string().min(1),
    modes: z.array(mode).min(1).readonly(),
    default: gauge.optional(),
  }),
  z.strictObject({
    ...numeric,
    kind: z.literal("MAX"),
    modes: z.tuple([z.literal("HARD")]).readonly(),
    default: maximum.optional(),
    defaultCeiling: amount.optional(),
  }),
  z.strictObject({ ...common, kind: z.literal("GATE"), default: gate.optional() }),
]);
export type LimitDeclaration = z.infer<typeof declarations>;
export type GaugeDeclaration = Extract<LimitDeclaration, { kind: "GAUGE" }>;
export type MaxDeclaration = Extract<LimitDeclaration, { kind: "MAX" }>;
export type GateDeclaration = Extract<LimitDeclaration, { kind: "GATE" }>;

function compatible(d: LimitDeclaration, term: LimitTerm) {
  if (d.kind === "GATE" || term.kind === "GATE") {
    return d.kind === term.kind;
  }
  return (
    d.kind === term.kind &&
    d.unit === term.unit &&
    (d.kind === "MAX" || d.modes.includes(term.mode)) &&
    (term.value === null || (term.value >= d.min && term.value <= d.max))
  );
}

function validDeclaration(d: LimitDeclaration) {
  return (
    (d.kind === "GATE" || (d.min <= d.max && new Set(d.modes).size === d.modes.length)) &&
    (d.kind !== "MAX" ||
      d.defaultCeiling === undefined ||
      (d.defaultCeiling >= d.min && d.defaultCeiling <= d.max)) &&
    (d.default ? compatible(d, d.default) : d.scope !== "instance")
  );
}

export const limitSchema = declarations.refine(validDeclaration);

export type Terms = Record<string, LimitTerm>;
export interface PolicyValues {
  limits: Terms;
  projects?: Record<string, Terms>;
}
export interface Snapshot extends PolicyValues {
  scope: "instance" | "organization";
  target: string;
  service: string;
  revision: number;
  /** Complete replacements, including fallbacks after each expiry. */
  schedule?: Array<PolicyValues & { effectiveAt: string }>;
}
export interface Observation {
  key: string;
  target: string;
  revision: number;
  observedAt: string;
  value: number;
  reserved: number;
}
let catalog: readonly LimitDeclaration[] = [];
export function registerLimits(
  entries: readonly { service: string; value: readonly LimitDeclaration[] }[],
) {
  const keys = new Set<string>();
  catalog = entries.flatMap(({ service, value }) =>
    value.map((item) => {
      const d = limitSchema.parse(item);
      if (!d.key.startsWith(service + ".") || keys.has(d.key)) {
        throw Error("Invalid limit owner or duplicate: " + d.key);
      }
      keys.add(d.key);
      return d;
    }),
  );
}
export function limitCatalog() {
  return catalog;
}
export function gauges() {
  return catalog.filter((d): d is GaugeDeclaration => d.kind === "GAUGE");
}
export function validateTerm(d: LimitDeclaration, input: unknown): LimitTerm {
  const result = termSchema.safeParse(input);
  if (!result.success || !compatible(d, result.data)) {
    throw Error("INVALID_LIMIT: " + d.key);
  }
  return result.data;
}

export function policyAt(snapshot: Snapshot, now = Date.now()): Snapshot {
  const { schedule, projects: _projects, ...base } = snapshot;
  let values: PolicyValues = snapshot;
  for (const change of schedule ?? []) {
    const at = instantSchema.safeParse(change.effectiveAt);
    if (!at.success) {
      throw Error("Invalid schedule");
    }
    if (at.data > fromEpochMilliseconds(now)) {
      break;
    }
    values = change;
  }
  return {
    ...base,
    limits: values.limits,
    ...(values.projects ? { projects: values.projects } : {}),
  };
}

export class LimitsService {
  constructor(
    readonly service: string,
    readonly declarations: readonly LimitDeclaration[] = limitCatalog(),
  ) {}
  evaluate(snapshot: Snapshot | undefined, key: string, projectId?: string, now = Date.now()) {
    const d = this.declarations.find((d) => d.key === key);
    if (
      !d ||
      !key.startsWith(this.service + ".") ||
      d.capabilityStatus !== "AVAILABLE" ||
      !snapshot ||
      snapshot.service !== this.service ||
      snapshot.scope !== (d.scope === "instance" ? "instance" : "organization")
    ) {
      return null;
    }
    const values = policyAt(snapshot, now);
    const overrides =
      d.scope === "project" &&
      projectId &&
      values.projects &&
      Object.hasOwn(values.projects, projectId)
        ? values.projects[projectId]
        : undefined;
    if (overrides !== undefined && !record(overrides)) {
      return null;
    }
    const t = termSchema.safeParse(
      overrides && Object.hasOwn(overrides, key) ? overrides[key] : values.limits?.[key],
    );
    return t.success && compatible(d, t.data) ? t.data : null;
  }
  unavailable(snapshot: Snapshot, now = Date.now()) {
    const issues: string[] = [];
    for (const d of this.declarations) {
      if (
        !d.key.startsWith(this.service + ".") ||
        (d.scope === "instance") !== (snapshot.scope === "instance")
      ) {
        continue;
      }
      if (!this.evaluate(snapshot, d.key, undefined, now)) {
        issues.push(d.key);
      }
      if (d.scope !== "project") {
        continue;
      }
      for (const [id, terms] of Object.entries(policyAt(snapshot, now).projects ?? {})) {
        if (
          (!record(terms) || Object.hasOwn(terms, d.key)) &&
          !this.evaluate(snapshot, d.key, id, now)
        ) {
          issues.push(d.key + ":" + id);
        }
      }
    }
    return issues;
  }
  admission(
    snapshot: Snapshot | undefined,
    key: string,
    current: number,
    delta = 1,
    projectId?: string,
  ) {
    if (!Number.isSafeInteger(current) || current < 0 || !Number.isSafeInteger(delta)) {
      throw Error("Invalid gauge count");
    }
    if (delta <= 0) {
      return null;
    }
    const term = this.evaluate(snapshot, key, projectId);
    if (term?.kind !== "GAUGE") {
      return "POLICY_UNAVAILABLE";
    }
    return term.value !== null && current + delta > term.value ? "LIMIT_EXCEEDED" : null;
  }
  maximum(snapshot: Snapshot | undefined, key: string, size: number, projectId?: string) {
    if (!Number.isSafeInteger(size) || size < 0) {
      throw Error("Invalid measurement");
    }
    const term = this.evaluate(snapshot, key, projectId);
    if (term?.kind !== "MAX") {
      return "POLICY_UNAVAILABLE";
    }
    return size > term.value ? "LIMIT_EXCEEDED" : null;
  }
  gate(snapshot: Snapshot | undefined, key: string, projectId?: string) {
    const term = this.evaluate(snapshot, key, projectId);
    if (term?.kind !== "GATE") {
      return "POLICY_UNAVAILABLE";
    }
    return term.value ? null : "FEATURE_DISABLED";
  }
  install(
    previous: Snapshot | undefined,
    next: Snapshot,
    scope: Snapshot["scope"],
    target: string,
  ) {
    if (
      next.service !== this.service ||
      next.scope !== scope ||
      !target ||
      next.target !== target ||
      !Number.isSafeInteger(next.revision) ||
      next.revision < 1 ||
      !record(next.limits) ||
      (next.projects !== undefined && !record(next.projects)) ||
      (next.schedule !== undefined && !Array.isArray(next.schedule))
    ) {
      throw Error("Invalid snapshot");
    }
    let last = "";
    for (const change of next.schedule ?? []) {
      if (!change || (change.projects !== undefined && !record(change.projects))) {
        throw Error("Invalid schedule");
      }
      const at = instantSchema.safeParse(change.effectiveAt);
      if (!at.success || at.data <= last || !record(change.limits)) {
        throw Error("Invalid schedule");
      }
      last = at.data;
    }
    if (
      previous &&
      (previous.service !== this.service || previous.scope !== scope || previous.target !== target)
    ) {
      throw Error("Invalid previous snapshot");
    }
    if (previous?.revision === next.revision && !isDeepStrictEqual(previous, next)) {
      throw Error("POLICY_CONFLICT");
    }
    return previous && previous.revision >= next.revision ? previous : next;
  }
}
function record(value: unknown) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
