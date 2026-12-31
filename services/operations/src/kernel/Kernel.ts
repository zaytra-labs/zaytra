import { instant, instantSchema, fromEpochMilliseconds } from "@zaytra/drizzle-query";
import {
  assign,
  planAt,
  compileSnapshots,
  type Version,
  type Plan,
  type Override,
} from "./Schedule.js";
import { bindAssignment } from "./AssignmentReceipts.js";
import { initialInstancePolicy } from "@zaytra/service-config/platform";
import type { CommandApplicationFact } from "@zaytra/event-contracts";
import {
  TransactionManager,
  CommandResults,
  type WorkflowRegistry,
  type WorkflowExecutionContext,
  type DrizzleDataSource,
  type ServiceBroker,
} from "@zaytra/service-runtime";
import {
  gauges,
  limitCatalog,
  policyAt,
  type Terms,
  getServiceConfig,
  validateTerm,
  type Snapshot,
  type LimitTerm,
  type LimitDeclaration,
  type Observation,
  LimitsService,
} from "@zaytra/service-config";
import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import type { OperatorContext } from "@zaytra/request-context";
const code = z.string().regex(/^[a-z][a-z0-9_-]{0,62}$/);
const terms = z.record(z.string(), z.unknown());
const override = z.strictObject({
  key: z.string(),
  term: z.unknown(),
  projectId: z.uuid().optional(),
  expiresAt: instantSchema.optional(),
});
export const assignment = z
  .strictObject({
    organizationId: z.uuid(),
    commandKey: z.string().trim().min(1).max(200),
    profileCode: code.optional(),
    profileVersionId: z.uuid().optional(),
    overrides: z.array(override).default([]),
    effectiveAt: z.union([z.literal("IMMEDIATE"), instantSchema]).default("IMMEDIATE"),
    replacePending: z.boolean().default(false),
    externalRef: z.string().max(256).optional(),
    reason: z.string().trim().min(1).max(512),
  })
  .refine((a) => !!a.profileCode !== !!a.profileVersionId);
export type Change =
  | {
      kind: "assign" | "provision";
      target: string;
      commandKey: string;
      profileCode?: string;
      profileVersionId?: string;
      overrides?: z.infer<typeof override>[];
      effectiveAt?: string;
      replacePending?: boolean;
      externalRef?: string;
      reason?: string;
    }
  | { kind: "cancel"; target: string; commandKey: string }
  | { kind: "draft" | "publish" | "settings"; target: string; commandKey: string; terms?: unknown };
/** The operator capability that a policy change needs. */
export function changeCapability(kind: Change["kind"]) {
  if (kind === "assign") {
    return "overrides:write";
  }
  return kind === "settings" ? "settings:write" : "profiles:write";
}
export type Request = { change: Change; principal: string; operator?: OperatorContext };
export interface PolicyFact {
  requireMfa?: { before: boolean; after: boolean };
  application: CommandApplicationFact;
  actor: string;
  role: string;
  roleEpoch: number;
  command:
    | "setInstanceLimits"
    | "saveProfile"
    | "publishProfile"
    | "updateInstanceSettings"
    | "setMaintenance"
    | "scheduleInstanceNotice";
}
export interface AssignmentEvent {
  actor: { type: "user"; id: string } | { type: "system"; id: string };
  id: string;
  application: CommandApplicationFact;
  payload: {
    organizationId: string;
    commandKey: string;
    profileCode: string;
    profileVersion: string;
    externalRef: string | null;
    effectiveAt: string;
  };
}
export type AssignmentRow = {
  target: string;
  provision: string | null;
  active: boolean;
  activation_error: string | null;
  purging: boolean;
  initial_event: AssignmentEvent | null;
};
type StoredPlan = Plan & {
  active: boolean;
  activationError: string | null;
};
type Row = {
  desired: Snapshot;
  installed: Snapshot | null;
  error: string | null;
  updated_at: string;
  confirmed_at: string | null;
  unavailable_keys: string[];
};
function validate(values: unknown, instance: boolean) {
  const entries = terms.parse(values);
  const result: Terms = {};
  for (const [key, value] of Object.entries(entries)) {
    const d = limitCatalog().find((g) => g.key === key && (g.scope === "instance") === instance);
    if (!d) {
      throw Error("UNKNOWN_LIMIT");
    }
    result[key] = validateTerm(d, value);
  }
  return result;
}
export function newDefaults(instance: boolean, previous: readonly LimitDeclaration[] = []): Terms {
  const known = new Set(previous.map((d) => d.key));
  return Object.fromEntries(
    limitCatalog()
      .filter((g) => !known.has(g.key) && (g.scope === "instance") === instance && g.default)
      .map((g) => [g.key, g.default!]),
  );
}
export class Kernel {
  get repository() {
    return this;
  }
  readonly txManager;
  readonly commandResults;
  readonly config;
  get db() {
    return this.txManager.getConnection();
  }
  get instance() {
    return this.workflow.instanceId;
  }
  constructor(
    readonly broker: ServiceBroker,
    readonly workflow: WorkflowRegistry,
    database: NodePgDatabase,
    readonly dbosDataSource: DrizzleDataSource,
    config: unknown = getServiceConfig("operations").service,
  ) {
    this.txManager = TransactionManager.forService<NodePgDatabase>("operations", database);
    this.commandResults = new CommandResults("operations", this.txManager);
    this.config = z
      .object({
        initialLimits: terms.optional(),
        initialProfile: terms.optional(),
        integrations: z.array(z.string()).default([]),
        freshnessSeconds: z.number().positive().default(120),
        ceilings: z.record(z.string(), z.number().int().nonnegative()).default({}),
      })
      .parse(config);
    for (const d of limitCatalog()) {
      if (d.kind === "MAX" && d.defaultCeiling !== undefined) {
        this.config.ceilings[d.key] ??= d.defaultCeiling;
      }
    }
  }
  private defaults(previous?: LimitDeclaration[]) {
    const defaults = newDefaults(false, previous);
    for (const [key, term] of Object.entries(defaults)) {
      const ceiling = this.config.ceilings[key];
      if (term.kind === "MAX" && ceiling !== undefined && term.value > ceiling) {
        defaults[key] = { ...term, value: ceiling };
      }
    }
    return defaults;
  }
  async initialize() {
    await this.txManager.run(async () => {
      const instance = this.instance;
      await this.db.execute(
        sql`select pg_advisory_xact_lock(hashtextextended('operations.setup',0))`,
      );
      const previous = (
        await this.db.execute<{ settings: Terms; catalog: LimitDeclaration[] }>(
          sql`select * from operations.setup where instance=${instance} for update`,
        )
      ).rows[0];
      for (const [key, value] of Object.entries(this.config.ceilings)) {
        const d = limitCatalog().find((d) => d.key === key);
        if (!d || d.kind === "GATE") {
          throw Error("UNKNOWN_LIMIT: " + key);
        }
        if (value < d.min || value > d.max) {
          throw Error("INVALID_LIMIT: " + key);
        }
      }
      if (previous && isDeepStrictEqual(previous.catalog, limitCatalog())) {
        await this.initializeInstance();
        return;
      }
      const added = newDefaults(true, previous?.catalog);
      const settings = previous
        ? { ...added, ...previous.settings }
        : validate({ ...added, ...this.config.initialLimits }, true);
      for (const key of Object.keys(added)) {
        this.ceiling(key, settings[key]!);
      }
      if (!previous) {
        const free = validate({ ...this.defaults(), ...this.config.initialProfile }, false);
        this.check(settings, true);
        this.check(free, false);
        await this.db.execute(
          sql`insert into operations.profile values ('free',${JSON.stringify(free)},1)`,
        );
        await this.db.execute(
          sql`insert into operations.profile_version(code,version,terms) values ('free',1,${JSON.stringify(free)})`,
        );
      } else {
        await this.extendFree(this.defaults(previous.catalog));
      }
      await this.db.execute(
        sql`insert into operations.setup values (${instance},${JSON.stringify(settings)},${JSON.stringify(limitCatalog())}) on conflict(instance) do update set catalog=excluded.catalog, settings=excluded.settings`,
      );
      await this.initializeInstance();
      await this.snapshots("instance", instance, settings);
      if (previous) {
        for (const row of (
          await this.db.execute<{ target: string }>(
            sql`select target from operations.assignment where not cancelled and not purging order by target for update`,
          )
        ).rows) {
          const plan = await this.plan(row.target);
          if (plan) {
            await this.snapshots("organization", row.target, plan.profile.terms, plan);
          }
        }
      }
    });
  }
  private async initializeInstance() {
    const desired = { instance: this.instance, revision: 1, settings: initialInstancePolicy };
    await this.db.execute(sql`INSERT INTO operations.instance_settings(instance,desired)
      VALUES (${this.instance},${JSON.stringify(desired)}::jsonb) ON CONFLICT DO NOTHING`);
  }
  // Only new declarations contribute defaults. Never republish an operator's draft
  // or change the version referenced by an existing assignment.
  private async extendFree(added: Terms) {
    if (!Object.keys(added).length) {
      return;
    }
    const row = (
      await this.db.execute<{ draft: Terms; terms: Terms; published: number }>(sql`
 select p.draft,p.published,v.terms from operations.profile p
 join operations.profile_version v on v.code=p.code and v.version=p.published
 where p.code='free' for update of p`)
    ).rows[0];
    if (!row) {
      throw Error("MISSING_FREE_PROFILE");
    }
    const next = { ...added, ...row.terms };
    if (isDeepStrictEqual(row.terms, next)) {
      return;
    }
    const draft = { ...added, ...row.draft };
    await this.db.execute(
      sql`update operations.profile set draft=${JSON.stringify(draft)} where code='free'`,
    );
    // A declaration without a default needs a deliberate publication.
    if (limitCatalog().some((d) => d.scope !== "instance" && !next[d.key])) {
      return;
    }
    this.check(next, false);
    const published = row.published + 1;
    await this.db.execute(
      sql`insert into operations.profile_version(code,version,terms) values ('free',${published},${JSON.stringify(next)})`,
    );
    await this.db.execute(
      sql`update operations.profile set published=${published} where code='free'`,
    );
  }
  private async plan(target: string, lock = false) {
    return (
      await this.db.execute<StoredPlan>(sql`
      select to_jsonb(v) as profile, a.overrides, a.scheduled, a.active,
             a.activation_error as "activationError"
      from operations.assignment a join operations.profile_version v on a.version_id=v.id
      where a.target=${target} and not cancelled ${lock ? sql`for update of a` : sql``}`)
    ).rows[0];
  }
  async snapshots(scope: Snapshot["scope"], target: string, values: Terms, plan?: Plan) {
    const result = compileSnapshots(
      scope,
      target,
      plan ?? {
        profile: { id: target, code: scope, version: 1, terms: values },
        overrides: [],
        scheduled: [],
      },
    );
    for (const s of Object.values(result)) {
      const prior = (
        await this.db.execute<{ desired: Snapshot }>(
          sql`select desired from operations.snapshot where scope=${scope} and target=${target} and service=${s.service} for update`,
        )
      ).rows[0]?.desired;
      if (prior) {
        s.revision = prior.revision;
        if (isDeepStrictEqual(prior, s)) {
          continue;
        }
        s.revision++;
      }
      await this.db.execute(
        sql`insert into operations.snapshot(scope,target,service,desired) values (${scope},${target},${s.service},${JSON.stringify(s)}) on conflict(scope,target,service) do update set desired=excluded.desired,error=null,updated_at=clock_timestamp()`,
      );
    }
    return result;
  }
  apply(request: Request, ctx: WorkflowExecutionContext, proof?: string | null) {
    return this.commandResults.once(ctx, "mutate", async () => {
      const { change, principal, operator } = request;
      const result = await this.mutate(change, ctx.commandId!, proof, operator, principal);
      if ((change.kind === "provision" || change.kind === "assign") && result.profileVersionId) {
        await bindAssignment(this, request, ctx.commandId!);
      }
      return result;
    });
  }
  async mutate(
    c: Change,
    commandId: string,
    proof?: string | null,
    operator?: OperatorContext,
    principal = "iam",
  ) {
    const { target, kind } = c;
    if (kind === "cancel") {
      // An absent assignment still needs a fence against a delayed provision.
      const rows = await this.db.execute(sql`
 insert into operations.assignment(target,overrides,provision,active,cancelled)
 values(${target},'[]',${c.commandKey},false,true)
 on conflict(target) do update set cancelled=true,initial_event=null
 where operations.assignment.provision=excluded.provision and not operations.assignment.active
   and not operations.assignment.purging
 returning target`);
      if (!rows.rows.length) {
        throw Error("PROVISION_MISMATCH");
      }
      return { kind, target };
    }
    if (kind === "settings" || kind === "draft" || kind === "publish") {
      if (!operator) {
        throw Error("FORBIDDEN");
      }
      code.parse(target);
      const next = kind === "publish" ? undefined : validate(c.terms, kind === "settings");
      if (kind === "settings") {
        this.check(next!, true);
        await this.db.execute(
          sql`update operations.setup set settings=${JSON.stringify(next)} where instance=${this.instance}`,
        );
        await this.snapshots("instance", this.instance, next!);
      } else if (kind === "draft") {
        await this.db.execute(
          sql`insert into operations.profile(code,draft) values (${target},${JSON.stringify(next)}) on conflict(code) do update set draft=excluded.draft`,
        );
      } else {
        const p = (
          await this.db.execute<{ draft: Terms; published: number }>(
            sql`update operations.profile set published=published+1 where code=${target} returning *`,
          )
        ).rows[0];
        if (!p) {
          throw Error("UNKNOWN_PROFILE");
        }
        this.check(validate(p.draft, false), false);
        await this.db.execute(
          sql`insert into operations.profile_version(code,version,terms) values (${target},${p.published},${JSON.stringify(p.draft)})`,
        );
      }
      const subject =
        kind === "settings"
          ? { type: "InstanceLimits", id: this.instance }
          : { type: "EntitlementProfile", id: target };
      const profileCommand = kind === "draft" ? "saveProfile" : "publishProfile";
      const fact: PolicyFact = {
        application: await this.commandResults.application(subject, [0], "policy"),
        actor: operator.subject,
        role: operator.role,
        roleEpoch: operator.roleEpoch,
        command: kind === "settings" ? "setInstanceLimits" : profileCommand,
      };
      return { kind, target, fact };
    }
    if (c.kind !== "assign" && c.kind !== "provision") {
      throw Error("INVALID_CHANGE");
    }
    const version = (
      await this.db.execute<Version>(
        sql`select * from operations.profile_version where ${c.profileVersionId ? sql`id=${c.profileVersionId}` : sql`code=${c.profileCode}`} order by version desc limit 1`,
      )
    ).rows[0];
    if (!version) {
      if (kind === "provision") {
        return { kind, target, rejection: "UNKNOWN_PROFILE" as const };
      }
      throw Error("UNKNOWN_PROFILE");
    }
    const resolved: Override[] = [];
    const overrides = c.overrides ?? [],
      seen = new Set<string>();
    const effective = { ...version.terms };
    for (const o of overrides) {
      const d = limitCatalog().find((g) => g.key === o.key);
      const key = o.key + ":" + (o.projectId ?? "");
      if (!d || d.scope === "instance" || (o.projectId && d.scope !== "project") || seen.has(key)) {
        throw Error("INVALID_OVERRIDE");
      }
      seen.add(key);
      const t = validateTerm(d, o.term);
      this.ceiling(o.key, t);
      resolved.push({ ...o, term: t });
      if (!o.projectId) {
        effective[o.key] = t;
      }
    }
    // Only deterministic validation before any write can reject a provision.
    // A transport or persistence failure must retry with the original identity.
    try {
      this.check(version.terms, false);
      this.check(effective, false);
    } catch (error) {
      if (kind !== "provision" || !(error instanceof Error)) {
        throw error;
      }
      if (error.message === "VALUE_ABOVE_CEILING") {
        return { kind, target, rejection: "VALUE_ABOVE_CEILING" as const };
      }
      if (error.message.startsWith("INVALID_LIMIT: ")) {
        return { kind, target, rejection: "INVALID_GAUGE" as const };
      }
      throw error;
    }
    if (kind === "assign" && proof === undefined) {
      throw Error("INVALID_TARGET");
    }
    const previous = await this.plan(target, true);
    const plan = assign(
      previous,
      version,
      resolved,
      c.effectiveAt ?? "IMMEDIATE",
      !!c.replacePending,
      Date.now(),
      !!operator,
    );
    const saved = await this.db.execute<{ initial_event: AssignmentEvent | null }>(sql`
      insert into operations.assignment(target,version_id,overrides,scheduled,provision,active,cancelled)
      values(${target},${plan.profile.id},${JSON.stringify(plan.overrides)},${JSON.stringify(plan.scheduled)},
        ${kind === "provision" ? c.commandKey : null},${kind === "assign"},false)
      on conflict(target) do update set version_id=excluded.version_id,overrides=excluded.overrides,
        scheduled=excluded.scheduled,active=true,activation_error=null
      where excluded.active and not operations.assignment.cancelled and not operations.assignment.purging
        and (operations.assignment.active or operations.assignment.provision=${proof ?? null})
      returning initial_event`);
    if (!saved.rows.length) {
      throw Error("PROVISION_CONFLICT");
    }
    const snapshots = await this.snapshots("organization", target, plan.profile.terms, plan);
    const application = await this.commandResults.application(
      { type: "Organization", id: target },
      [0],
    );
    const event: AssignmentEvent = {
      actor: operator ? { type: "user", id: operator.subject } : { type: "system", id: principal },
      id: commandId,
      application,
      payload: {
        organizationId: target,
        commandKey: c.commandKey,
        profileCode: version.code,
        profileVersion: String(version.version),
        externalRef: c.externalRef ?? null,
        effectiveAt:
          !c.effectiveAt || c.effectiveAt === "IMMEDIATE"
            ? application.appliedAt
            : instant(c.effectiveAt),
      },
    };
    if (kind === "provision") {
      await this.db.execute(
        sql`update operations.assignment set initial_event=${JSON.stringify(event)} where target=${target}`,
      );
      return { kind, target, profileVersionId: version.id, iam: snapshots.iam };
    }
    return {
      kind,
      target,
      profileVersionId: version.id,
      event,
      initial: saved.rows[0]!.initial_event,
    };
  }
  async initialPublished(event: AssignmentEvent) {
    await this.db.execute(
      sql`update operations.assignment set initial_event=null where target=${event.payload.organizationId} and initial_event->>'id'=${event.id}`,
    );
  }
  async assignments(after: string | undefined, limit: number) {
    return (
      await this.db.execute<AssignmentRow>(
        sql`select target,provision,active,activation_error,purging,initial_event from operations.assignment where not cancelled and target>${after ?? ""} order by target limit ${limit}`,
      )
    ).rows;
  }
  async activate(row: AssignmentRow) {
    return !!(
      await this.db.execute(
        sql`update operations.assignment set active=true,activation_error=null where target=${row.target} and provision is not distinct from ${row.provision} and not cancelled and not purging returning target`,
      )
    ).rows.length;
  }
  async retire(row: AssignmentRow) {
    await this.db
      .execute(sql`update operations.assignment set active=false,cancelled=true,activation_error=null,initial_event=null
 where target=${row.target} and provision is not distinct from ${row.provision} and not purging`);
  }
  async activationError(row: AssignmentRow, error: string, purging = false) {
    // A delayed status or provision proof must never reactivate a closing assignment.
    await this.db.execute(sql`
      UPDATE operations.assignment
      SET activation_error=${error}, active=active AND NOT ${purging}, purging=purging OR ${purging}
      WHERE target=${row.target} AND provision IS NOT DISTINCT FROM ${row.provision}
        AND NOT cancelled AND (NOT purging OR ${purging})`);
  }
  ceiling(key: string, term: LimitTerm) {
    if (term.kind === "GATE") {
      return;
    }
    const max = this.config.ceilings[key];
    if (max !== undefined && (term.value === null || term.value > max)) {
      throw Error("VALUE_ABOVE_CEILING");
    }
  }
  check(values: Terms, instance: boolean) {
    for (const d of limitCatalog().filter((g) => (g.scope === "instance") === instance)) {
      this.ceiling(d.key, validateTerm(d, values[d.key]));
    }
  }
  async profiles() {
    const profiles = (
      await this.db.execute<{ code: string; draft: Terms; published: number }>(
        sql`select * from operations.profile order by code`,
      )
    ).rows;
    const versions = (
      await this.db.execute<{ id: string; code: string; terms: Terms }>(
        sql`select * from operations.profile_version order by version desc`,
      )
    ).rows;
    return { profiles, versions };
  }
  async state(target: string, scope: Snapshot["scope"] = "organization") {
    const rows = (
      await this.db.execute<Row>(
        sql`select * from operations.snapshot where scope=${scope} and target=${target} order by service`,
      )
    ).rows;
    const samples = (
      await this.db.execute<{ sample: Observation }>(
        sql`select sample from operations.observation where scope=${scope} and target=${target}`,
      )
    ).rows;
    const now = Date.now();
    const stored = scope === "instance" ? undefined : await this.plan(target);
    const live = stored && planAt(stored, now);
    const profile = stored &&
      live && {
        code: live.profile.code,
        version: live.profile.version,
        id: live.profile.id,
        overrides: live.overrides,
        active: stored.active,
        activationError: stored.activationError,
        scheduled: live.scheduled.map(({ profile: next, ...step }) => ({
          ...step,
          profileCode: next?.code,
          profileVersionId: next?.id,
          version: next?.version,
        })),
      };
    return {
      profile,
      services: rows.map(
        ({ desired, installed, error, updated_at, confirmed_at, unavailable_keys }) => {
          const lag = desired.revision - (installed?.revision ?? 0);
          const evaluator = new LimitsService(desired.service);
          const observations = gauges()
            .filter(
              (d) =>
                d.key.startsWith(desired.service + ".") &&
                (d.scope === "instance") === (scope === "instance"),
            )
            .flatMap((d) => {
              const reports = samples.map((r) => r.sample).filter((s) => s.key === d.key);
              return (reports.length ? reports : [null]).map((s) => {
                const term = evaluator.evaluate(installed ?? undefined, d.key, s?.target);
                const available =
                  !!s &&
                  !error &&
                  !!term &&
                  !unavailable_keys.includes(d.key) &&
                  !(d.scope === "project" && unavailable_keys.includes(d.key + ":" + s.target));
                return {
                  key: d.key,
                  target: s?.target ?? target,
                  value: s?.value ?? null,
                  reserved: s?.reserved ?? null,
                  observedAt: s?.observedAt ?? null,
                  available,
                  stale:
                    !s ||
                    !available ||
                    !!lag ||
                    instant(s.observedAt) <
                      fromEpochMilliseconds(Date.now() - this.config.freshnessSeconds * 1000),
                };
              });
            });
          return {
            desired,
            installed,
            effective: installed && policyAt(installed, now),
            unavailableKeys: installed
              ? [...new Set([...unavailable_keys, ...evaluator.unavailable(installed, now)])]
              : [],
            lag,
            error,
            updatedAt: updated_at,
            confirmedAt: confirmed_at,
            observations,
          };
        },
      ),
    };
  }
}
