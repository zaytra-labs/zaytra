import { timestampFields } from "@zaytra/graphql-admin-foundation";
import { inspectionQueries } from "./inspection.js";
import { instanceResolvers } from "./instance.js";
import { randomUUID } from "node:crypto";
import { GlobalIdEntity, encodeGlobalIdByType, parseGlobalId } from "@zaytra/graphql-global-id";
import type { OperatorContext } from "@zaytra/request-context";
import {
  limitCatalog,
  policyAt,
  termSchema,
  type LimitTerm,
  type Snapshot,
  type Terms,
} from "@zaytra/service-config";
import { z } from "zod";
import { assignment, changeCapability, type Kernel, type Change } from "../../kernel/Kernel.js";
import { reconcile, submit } from "../../actions.js";
import { OperationsDenied } from "../endpoint.js";

import type { Override as AssignedOverride } from "../../kernel/Schedule.js";
type Input = {
  key: string;
  kind: LimitTerm["kind"];
  unit?: "count" | "bytes" | null;
  mode?: "HARD" | "UNLIMITED" | null;
  enabled?: boolean | null;
  value?: number | null;
};
type Override = { term: Input; projectId?: string | null; expiresAt?: string | null };
type Named = { code: string; commandKey: string };
type Apply = {
  organizationId: string;
  profileCode: string;
  commandKey: string;
  reason: string;
  overrides: Override[];
  effectiveAt?: string | null;
  replacePending?: boolean | null;
};

function resource(value: string, type: "Organization" | "Project") {
  const id = parseGlobalId(value);
  if (id.typeName !== type) {
    throw Error("Invalid resource");
  }
  return z.uuid().parse(id.id);
}

function asTerm({ kind, unit, mode, value, enabled }: Input): LimitTerm {
  if (kind === "GATE") {
    if (unit != null || mode != null || value != null) {
      throw Error("INVALID_GATE");
    }
    return termSchema.parse({ kind, value: enabled });
  }
  if (enabled != null) {
    throw Error("INVALID_LIMIT");
  }
  return termSchema.parse({ kind, unit, mode, value: value ?? null });
}
function display(key: string, term: LimitTerm) {
  return term.kind === "GATE" ? { key, kind: term.kind, enabled: term.value } : { key, ...term };
}
function displayOverride(o: AssignedOverride) {
  return {
    term: display(o.key, o.term),
    projectId: o.projectId ? encodeGlobalIdByType(o.projectId, GlobalIdEntity.Project) : null,
    expiresAt: o.expiresAt,
  };
}
export function asTerms(inputs: Input[]): Terms {
  const entries = inputs.map((item) => [item.key, asTerm(item)] as const);
  if (new Set(inputs.map((t) => t.key)).size !== inputs.length) {
    throw Error("Duplicate limit");
  }
  return Object.fromEntries(entries);
}
function asList(terms: Terms) {
  return Object.entries(terms).map(([key, v]) => display(key, v));
}
function snapshot(s?: Snapshot | null) {
  if (!s) {
    return null;
  }
  return {
    service: s.service,
    revision: s.revision,
    limits: asList(s.limits),
    projects: Object.entries(s.projects ?? {}).flatMap(([id, terms]) =>
      asList(terms).map((term) => ({
        term,
        projectId: encodeGlobalIdByType(id, GlobalIdEntity.Project),
      })),
    ),
  };
}
async function state(k: Kernel, organizationId?: string | null) {
  const { profile, services } =
    organizationId != null
      ? await k.state(resource(organizationId, "Organization"))
      : await k.state(k.instance, "instance");
  const catalog = limitCatalog().map((d) => ({
    ...d,
    ceiling: k.config.ceilings[d.key],
    available: d.capabilityStatus === "AVAILABLE",
    modes: d.kind === "GATE" ? [] : d.modes,
    defaultTerm: d.default
      ? display(
          d.key,
          d.default.kind === "MAX"
            ? {
                ...d.default,
                value: Math.min(d.default.value, k.config.ceilings[d.key] ?? d.default.value),
              }
            : d.default,
        )
      : null,
  }));
  const projectKeys = new Set(catalog.filter((d) => d.scope === "project").map((d) => d.key));
  return {
    catalog,
    profile: profile
      ? {
          ...profile,
          overrides: profile.overrides.map(displayOverride),
          scheduled: profile.scheduled.map((step) => ({
            ...step,
            overrides: step.overrides.map(displayOverride),
          })),
        }
      : null,
    services: services.map((s) => ({
      ...s,
      desired: snapshot(policyAt(s.desired)),
      installed: snapshot(s.installed),
      effective: snapshot(s.effective),
      updatedAt: s.updatedAt,
      confirmedAt: s.confirmedAt,
      observations: s.observations.map((o) => ({
        ...o,
        projectId:
          projectKeys.has(o.key) && o.observedAt
            ? encodeGlobalIdByType(o.target, GlobalIdEntity.Project)
            : null,
      })),
    })),
  };
}

export function ops(k: Kernel) {
  const instance = instanceResolvers(k);
  const permit = (ctx: OperatorContext, capability: string) => {
    if (!ctx.capabilities.includes(capability) || ctx.target) {
      throw new OperationsDenied(capability);
    }
  };
  const command = async (ctx: OperatorContext, c: Change) => {
    const capability = changeCapability(c.kind);
    permit(ctx, capability);
    const commandKey = z.string().trim().min(1).max(200).parse(c.commandKey);
    try {
      return await submit(k, {
        principal: "operator:" + ctx.subject,
        operator: ctx,
        change: { ...c, commandKey },
      });
    } catch (error) {
      if (
        error instanceof Error &&
        ["OPERATOR_ACCESS_DENIED", "FORBIDDEN"].includes(error.message)
      ) {
        throw new OperationsDenied(capability);
      }
      throw error;
    }
  };

  return {
    OperationsOverride: timestampFields("expiresAt"),
    OperationsSwitch: timestampFields("effectiveAt"),
    OperationsObservation: timestampFields("observedAt"),
    OperationsDelivery: timestampFields("updatedAt", "confirmedAt"),
    InstanceSettingsState: timestampFields("confirmedAt"),
    InstanceNoticeState: timestampFields("sendAt", "acceptedAt"),
    ExecutorHeartbeat: timestampFields("lastHeartbeatAt"),
    Query: {
      ...instance.Query,
      ...inspectionQueries(k),
      entitlementProfiles: async (_: unknown, __: unknown, ctx: OperatorContext) => {
        permit(ctx, "profiles:read");
        const { profiles, versions } = await k.profiles();
        return profiles.map((p) => ({
          ...p,
          id: encodeGlobalIdByType(p.code, "EntitlementProfile"),
          draft: asList(p.draft),
          versions: versions
            .filter((v) => v.code === p.code)
            .map((v) => ({
              ...v,
              id: encodeGlobalIdByType(v.id, "EntitlementVersion"),
              terms: asList(v.terms),
            })),
        }));
      },
      entitlementState: async (
        _: unknown,
        a: { organizationId?: string | null },
        ctx: OperatorContext,
      ) => {
        permit(ctx, "resources:read");
        return state(k, a.organizationId);
      },
    },
    Mutation: {
      ...instance.Mutation,
      applyEntitlements: async (_: unknown, a: Apply, ctx: OperatorContext) => {
        permit(ctx, "overrides:write");
        const overrides = a.overrides.map(({ term, projectId, expiresAt }) => ({
          ...(expiresAt == null ? {} : { expiresAt }),
          key: term.key,
          term: asTerm(term),
          ...(projectId == null ? {} : { projectId: resource(projectId, GlobalIdEntity.Project) }),
        }));
        const { organizationId, ...change } = assignment.parse({
          ...a,
          effectiveAt: a.effectiveAt ?? "IMMEDIATE",
          replacePending: a.replacePending ?? false,
          organizationId: resource(a.organizationId, "Organization"),
          overrides,
        });
        const r = await command(ctx, { ...change, kind: "assign", target: organizationId });
        if ("state" in r) {
          throw Error("Organization purged");
        }
        if (!r.profileVersionId) {
          throw Error("Assignment rejected");
        }
        return encodeGlobalIdByType(r.profileVersionId, "EntitlementVersion");
      },
      saveProfile: async (_: unknown, a: Named & { terms: Input[] }, ctx: OperatorContext) => {
        permit(ctx, "profiles:write");
        await command(ctx, {
          kind: "draft",
          target: a.code,
          terms: asTerms(a.terms),
          commandKey: a.commandKey,
        });
        return true;
      },
      publishProfile: async (_: unknown, a: Named, ctx: OperatorContext) =>
        !!(await command(ctx, { kind: "publish", target: a.code, commandKey: a.commandKey })),
      setInstanceLimits: async (
        _: unknown,
        a: { commandKey: string; terms: Input[] },
        ctx: OperatorContext,
      ) => {
        permit(ctx, "settings:write");
        await command(ctx, {
          kind: "settings",
          target: "instance",
          terms: asTerms(a.terms),
          commandKey: a.commandKey,
        });
        return true;
      },
      retrySnapshots: async (_: unknown, __: unknown, ctx: OperatorContext) => {
        permit(ctx, "snapshots:retry");
        await reconcile(k.broker, randomUUID());
        return true;
      },
    },
  };
}
