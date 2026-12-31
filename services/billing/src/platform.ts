import { instant, fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import type { IAM, Operations } from "@zaytra/broker-contracts";
import type { Config, evaluate } from "./domain.js";
import { key } from "./domain.js";

export type Command =
  | {
      name: "operations.applyEntitlements";
      input: Operations.ApplyEntitlementsParams;
      replaceProfile: boolean;
    }
  | { name: "iam.setHold"; input: IAM.SetHoldParams }
  | { name: "iam.clearHold"; input: IAM.ClearHoldParams };
export type Observation = {
  active: boolean;
  billingHold: boolean;
  org: IAM.OrganizationState;
  profile: Operations.GetEntitlementStateResult["profile"];
  synchronized: boolean;
};
export type Receipt = { ok: true } | { ok: false; error: string };
export interface Platform {
  observe(organizationId: string): Promise<Observation>;
  send(command: Command): Promise<Receipt>;
}
export type Call = (name: string, input: Record<string, unknown>) => Promise<unknown>;

const assignment = z.object({
  kind: z.literal("assign"),
  target: z.uuid(),
  profileVersionId: z.uuid(),
});
const hold = z.object({
  source: z.literal("BILLING"),
  active: z.boolean(),
  changed: z.boolean(),
  generation: z.int().nonnegative(),
  effectiveSuspended: z.boolean(),
});
const purged = z.object({ state: z.literal("PURGED") });
const errorResult = z.object({ error: z.string().min(1) });

export function observation(
  org: IAM.OrganizationState,
  policy: Operations.GetEntitlementStateResult,
): Observation {
  if (
    !Array.isArray(org.holds) ||
    !Array.isArray(policy.services) ||
    !Number.isInteger(org.lifecycleGeneration) ||
    !("deletionRequest" in org) ||
    (policy.profile &&
      (!policy.profile.id ||
        !policy.profile.code ||
        !Array.isArray(policy.profile.overrides) ||
        !Array.isArray(policy.profile.scheduled)))
  ) {
    throw Error("Incomplete platform state");
  }
  const profile = policy.profile;
  const active = org.lifecycle === "ACTIVE" && !org.deletionRequest;
  return {
    active,
    org,
    profile,
    billingHold: org.holds.some((h) => h.active && h.source === "BILLING"),
    synchronized:
      active &&
      !!profile?.active &&
      !profile.activationError &&
      policy.services.length > 0 &&
      policy.services.every(
        (s) =>
          s.lag === 0 &&
          !s.error &&
          !!s.effective &&
          !!s.installed &&
          s.installed.revision === s.desired.revision &&
          s.desired.target === org.organizationId &&
          s.installed.service === s.desired.service &&
          s.installed.target === org.organizationId &&
          !s.unavailableKeys.length,
      ),
  };
}

export function brokerPlatform(call: Call): Platform {
  return {
    async observe(organizationId) {
      const query: IAM.ListOrganizationStatesParams = { organizationId, limit: 1 };
      const result = (await call("iam.listOrganizationStates", {
        ...query,
      })) as IAM.ListOrganizationStatesResult;
      const org = result.items.find((item) => item.organizationId === organizationId);
      if (!org) {
        throw Error("Unknown organization");
      }
      const policy =
        org.lifecycle === "ACTIVE"
          ? ((await call("operations.getEntitlementState", {
              organizationId,
            })) as Operations.GetEntitlementStateResult)
          : { services: [] };
      return observation(org, policy);
    },
    async send(command) {
      const result = await call(command.name, { ...command.input });
      if (purged.safeParse(result).success) {
        return { ok: false, error: "PURGED" };
      }
      if (command.name === "operations.applyEntitlements") {
        const applied: Operations.ApplyEntitlementsResult = assignment.parse(result);
        if (
          applied.target !== command.input.organizationId ||
          (command.input.profileVersionId &&
            applied.profileVersionId !== command.input.profileVersionId)
        ) {
          throw Error("Unexpected assignment");
        }
      } else {
        const rejected = errorResult.safeParse(result);
        if (rejected.success) {
          return { ok: false, error: rejected.data.error };
        }
        const applied: IAM.HoldResult = hold.parse(result);
        if (applied.active !== (command.name === "iam.setHold")) {
          throw Error("Unexpected billing hold");
        }
      }
      return { ok: true };
    },
  };
}

export type Decision = { command: Command; refresh: boolean };

// Unknown outcomes stop this pass. The next run resumes the exact persisted command.
export async function reconcileAccount(
  pending: Command | null,
  synchronize: () => Promise<Decision | null>,
  deliver: (command: Command) => Promise<void | boolean>,
) {
  if (pending && (await deliver(pending)) === false) {
    return;
  }
  for (let pass = 0; pass < 3; pass++) {
    const decision = await synchronize();
    if (!decision || (await deliver(decision.command)) === false || !decision.refresh) {
      return;
    }
  }
}

export function decide(
  config: Config,
  organizationId: string,
  generation: string,
  desired: ReturnType<typeof evaluate>,
  observed: Observation | null,
  managed: Operations.Override[] = [],
  now = Date.now(),
): Decision | null {
  if (config.platform === "detached" || !observed?.active || desired.review.length) {
    return null;
  }
  const id = (action: string) =>
    key(
      config.instance,
      config.provider,
      config.environment,
      config.account,
      organizationId,
      generation,
      action,
    );
  const reason = "Reconciled billing account";
  if (desired.hold && !observed.billingHold) {
    return {
      command: { name: "iam.setHold", input: { organizationId, commandKey: id("hold"), reason } },
      refresh: desired.managed,
    };
  }

  if (desired.managed) {
    const profile = observed.profile;
    const plan = desired.selected;
    const version = plan ? plan.profileVersionId : config.freeProfileVersionId;
    const matches = version ? profile?.id === version : profile?.code === desired.profile;
    const future =
      plan?.effectiveAt && instant(plan.effectiveAt) > fromEpochMilliseconds(now)
        ? plan.effectiveAt
        : undefined;
    const overrides = (plan?.overrides ?? []).filter(
      (o) => !o.expiresAt || instant(o.expiresAt) > fromEpochMilliseconds(now),
    );
    const review = () => {
      desired.review.push("ASSIGNMENT_REVIEW");
      return null;
    };
    if (!profile?.active || profile.activationError) {
      return review();
    }
    if (future && overrides.some((o) => o.expiresAt && instant(o.expiresAt) <= instant(future))) {
      return review();
    }
    if (profile.scheduled.length) {
      const [step] = profile.scheduled;
      const sameProfile = version
        ? step?.profileVersionId === version
        : step?.profileCode === desired.profile;
      if (
        !future ||
        profile.scheduled.length !== 1 ||
        !step ||
        instant(step.effectiveAt) !== instant(future) ||
        !(step.profileVersionId || step.profileCode ? sameProfile : matches) ||
        !isDeepStrictEqual(step.overrides, overrides)
      ) {
        return review();
      }
    } else {
      const existing = profile.overrides;
      const owns = (o: Operations.Override) => managed.some((m) => isDeepStrictEqual(m, o));
      const stale = existing.some(
        (o) =>
          owns(o) &&
          !o.expiresAt &&
          !overrides.some((n) => n.key === o.key && n.projectId === o.projectId),
      );
      const missing = overrides.filter((o) => !existing.some((p) => isDeepStrictEqual(p, o)));
      if (!matches || stale || missing.length) {
        // Changing the profile or sending an empty list replaces permanent exceptions.
        if ((!matches || stale) && existing.some((o) => !o.expiresAt && !owns(o))) {
          return review();
        }
        if (matches && stale && overrides.length) {
          return review();
        }
        if (
          missing.some((n) =>
            existing.some(
              (o) => n.key === o.key && n.projectId === o.projectId && (!owns(o) || !!o.expiresAt),
            ),
          )
        ) {
          return review();
        }
        const edits = matches
          ? missing
          : overrides.filter((n) => !n.expiresAt || !existing.some((o) => isDeepStrictEqual(o, n)));
        return {
          command: {
            name: "operations.applyEntitlements",
            replaceProfile: !matches,
            input: {
              organizationId,
              commandKey: id("terms"),
              reason,
              ...(matches || version
                ? { profileVersionId: version ?? profile.id }
                : { profileCode: desired.profile }),
              overrides: edits,
              effectiveAt: future ?? "IMMEDIATE",
              externalRef: key(config.instance, config.account, organizationId),
            },
          },
          refresh: true,
        };
      }
    }
  }
  if (!desired.hold && observed.billingHold && observed.synchronized) {
    return {
      command: {
        name: "iam.clearHold",
        input: { organizationId, commandKey: id("release"), reason },
      },
      refresh: false,
    };
  }
  return null;
}
