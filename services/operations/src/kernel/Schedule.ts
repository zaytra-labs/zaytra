import { instant, fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { isDeepStrictEqual } from "node:util";
import {
  limitCatalog,
  type LimitTerm,
  type PolicyValues,
  type Snapshot,
  type Terms,
} from "@zaytra/service-config";

export type Version = { code: string; version: number; terms: Terms; id: string };
export type Override = { key: string; term: LimitTerm; projectId?: string; expiresAt?: string };
export type Switch = { effectiveAt: string; profile?: Version; overrides: Override[] };
export type Plan = { profile: Version; overrides: Override[]; scheduled: Switch[] };

const identity = (o: Override) => o.key + ":" + (o.projectId ?? "");
const active = (o: Override, at: string) => !o.expiresAt || instant(o.expiresAt) > at;

function merge(current: Override[], incoming: Override[], changeProfile: boolean) {
  const values = new Map<string, Override>();
  for (const o of current) {
    if (!changeProfile || o.expiresAt) {
      values.set(identity(o), o);
    }
  }
  for (const o of incoming) {
    values.set(identity(o), o);
  }
  return [...values.values()];
}

/** Read the same pinned version and active exceptions on either side of a restart. */
export function planAt(plan: Plan, now: number): Plan {
  return planAtInstant(plan, fromEpochMilliseconds(now));
}

function planAtInstant(plan: Plan, now: string): Plan {
  let { profile, overrides } = plan;
  const scheduled: Switch[] = [];
  for (const step of plan.scheduled) {
    if (instant(step.effectiveAt) > now) {
      scheduled.push(step);
      continue;
    }
    overrides = merge(overrides, step.overrides, !!step.profile);
    profile = step.profile ?? profile;
  }
  return { profile, overrides: overrides.filter((o) => active(o, now)), scheduled };
}

function overlaps(a: Override, b: Override, startA: string, startB: string) {
  return identity(a) === identity(b) && active(a, startB) && active(b, startA);
}

export function assign(
  previous: Plan | undefined,
  version: Version,
  overrides: Override[],
  effectiveAt: string,
  replacePending: boolean,
  nowMs: number,
  editing = false,
): Plan {
  const now = fromEpochMilliseconds(nowMs);
  const start = effectiveAt === "IMMEDIATE" ? now : instant(effectiveAt);
  const prior = previous && planAtInstant(previous, now);
  // Ops submits the active list, including unchanged temporary exceptions. Keep their original
  // window across a profile switch even if it ends before the scheduled effective instant.
  const unchanged = (o: Override) =>
    editing && !!o.expiresAt && prior?.overrides.some((p) => isDeepStrictEqual(p, o));
  const edits = overrides.filter((o) => !unchanged(o));
  if (edits.some((o) => !active(o, start > now ? start : now))) {
    throw Error("INVALID_EFFECTIVE_INTERVAL");
  }
  if (!prior) {
    if (start > now) {
      throw Error("MISSING_CURRENT_ASSIGNMENT");
    }
    return { profile: version, overrides, scheduled: [] };
  }
  const current = prior;
  // A return to today's version after a pending switch is a profile decision too.
  const pendingProfile = current.scheduled.find((step) => step.profile);
  const changesProfile =
    version.id !== current.profile.id ||
    !overrides.length ||
    !!(
      pendingProfile &&
      (instant(pendingProfile.effectiveAt) < start || (replacePending && start <= now))
    );
  const scheduled: Switch[] = [];
  const conflict = () => {
    if (!replacePending) {
      throw Error("PENDING_CHANGE_CONFLICT");
    }
  };
  for (const o of current.overrides) {
    if (!o.expiresAt || !active(o, start)) {
      continue;
    }
    if (edits.some((next) => overlaps(o, next, now, start))) {
      conflict();
    }
    if (
      editing &&
      version.id === current.profile.id &&
      !overrides.some((next) => identity(next) === identity(o))
    ) {
      conflict();
    }
  }
  // An immediate editor submission replaces the displayed set. A scheduled edit can
  // shorten an existing exception without changing its value before the new instant.
  const retained = editing
    ? current.overrides.flatMap((o) => {
        if (overrides.some((next) => identity(next) === identity(o))) {
          return [o];
        }
        if (o.expiresAt && version.id !== current.profile.id && !replacePending) {
          return [o];
        }
        if (start <= now) {
          return [];
        }
        return [active(o, start) ? { ...o, expiresAt: start } : o];
      })
    : current.overrides;
  const existing = retained.map((o) =>
    start > now && o.expiresAt && edits.some((next) => overlaps(o, next, now, start))
      ? { ...o, expiresAt: start }
      : o,
  );
  // Replacement removes only overlapping pending changes, including in a grouped switch.
  for (const step of current.scheduled) {
    const at = instant(step.effectiveAt);
    const keep = step.overrides.filter((o) => {
      // Permanent values grouped with a replaced profile belong to that assignment.
      if (changesProfile && step.profile && !o.expiresAt) {
        return false;
      }
      if (!edits.some((next) => overlaps(o, next, at, start))) {
        return true;
      }
      conflict();
      return false;
    });
    let profile = step.profile;
    if (changesProfile && profile) {
      conflict();
      profile = undefined;
    }
    if (keep.length || profile) {
      scheduled.push({ effectiveAt: step.effectiveAt, profile, overrides: keep });
    }
  }
  if (start <= now) {
    return {
      profile: version,
      overrides: merge(existing, edits, changesProfile),
      scheduled,
    };
  }
  // A grouped profile switch and explicit exceptions at the same instant are simultaneous.
  // Coalesce them so their order of submission cannot drop a project exception.
  const concurrent = scheduled.find((step) => instant(step.effectiveAt) === start);
  if (concurrent) {
    if (changesProfile) {
      concurrent.profile = version;
    }
    concurrent.overrides.push(...edits);
  } else if (changesProfile || edits.length) {
    scheduled.push({
      effectiveAt: start,
      ...(changesProfile ? { profile: version } : {}),
      overrides: edits,
    });
  }
  scheduled.sort((a, b) => instant(a.effectiveAt).localeCompare(instant(b.effectiveAt)));
  return { ...current, overrides: existing, scheduled };
}

function valuesFor(service: string, scope: Snapshot["scope"], plan: Plan): PolicyValues {
  const limits: Terms = {};
  const projects: Record<string, Terms> = {};
  for (const d of limitCatalog()) {
    if (!d.key.startsWith(service + ".") || (scope === "instance") !== (d.scope === "instance")) {
      continue;
    }
    const value = plan.profile.terms[d.key];
    if (value) {
      limits[d.key] = value;
    }
    for (const o of plan.overrides) {
      if (o.key !== d.key) {
        continue;
      }
      const dest = o.projectId ? (projects[o.projectId] ??= {}) : limits;
      dest[o.key] = o.term;
    }
  }
  return { limits, projects };
}

/** A complete frame per transition prevents a project fallback from outliving its base value. */
export function compileSnapshots(scope: Snapshot["scope"], target: string, plan: Plan) {
  const services = new Set(
    limitCatalog()
      .filter((d) => (d.scope === "instance") === (scope === "instance"))
      .map((d) => d.key.split(".")[0]!),
  );
  const times = new Set<string>();
  for (const step of plan.scheduled) {
    times.add(instant(step.effectiveAt));
  }
  for (const o of [...plan.overrides, ...plan.scheduled.flatMap((step) => step.overrides)]) {
    if (o.expiresAt) {
      times.add(instant(o.expiresAt));
    }
  }
  const ordered = [...times].sort();
  const result: Record<string, Snapshot> = {};
  for (const service of services) {
    let values = valuesFor(service, scope, plan);
    const snapshot: Snapshot = { scope, target, service, revision: 1, ...values };
    for (const time of ordered) {
      const next = valuesFor(service, scope, planAtInstant(plan, time));
      if (isDeepStrictEqual(values, next)) {
        continue;
      }
      (snapshot.schedule ??= []).push({ effectiveAt: time, ...next });
      values = next;
    }
    result[service] = snapshot;
  }
  return result;
}
