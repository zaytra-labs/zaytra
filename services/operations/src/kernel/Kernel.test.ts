import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { assign, compileSnapshots, planAt } from "./Schedule.js";
import { afterAll, beforeAll, beforeEach, expect, it, jest } from "@jest/globals";
import { publicationIdentity, registerAuditContract } from "@zaytra/event-contracts";
import * as runtime from "@zaytra/service-runtime";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  registerLimits,
  LimitsService,
  type GaugeDeclaration,
  type GaugeTerm,
  type Snapshot,
} from "@zaytra/service-config";
import type { OperatorContext } from "@zaytra/request-context";
import type { WorkflowExecutionContext } from "@zaytra/service-runtime";
import { acknowledge, deliveryPage, failDelivery } from "./Delivery.js";
import {
  outstandingAssignments,
  settleAssignment,
  terminalAssignment,
} from "./AssignmentReceipts.js";
import { OperationsActions, submit } from "../actions.js";
import { Kernel, type Change } from "./Kernel.js";

import { initialInstancePolicy } from "@zaytra/service-config/platform";
import {
  applyInstance,
  deliverInstance,
  listNotices,
  pendingInstance,
  readInstance,
  recordInstanceDelivery,
  type InstanceChange,
} from "./Instance.js";

// Replace the DBOS step boundaries only. Reconciliation, publication, effect receipts
// and the assignment writes below use the production implementations.
const step = () => () => {};
const transaction = (): MethodDecorator => (_target, _key, descriptor: PropertyDescriptor) => {
  const run = descriptor.value;
  descriptor.value = function (this: { transactionKernel: Kernel }, ...args: unknown[]) {
    return this.transactionKernel.txManager.run(() => run.apply(this, args));
  };
};
jest.unstable_mockModule("@zaytra/service-runtime", () => ({
  ...runtime,
  BrokerWorkflows: class {
    constructor(readonly broker: unknown) {}
  },
  Workflow: step,
  WorkflowStep: step,
  SideEffectStep: step,
  ChildWorkflowStep: step,
}));
jest.unstable_mockModule("../workflows/OperationsTransactionalStep.js", () => ({
  TransactionalStep: transaction,
  CommandEffects: runtime.createCommandEffects<Kernel>(transaction, (work) => work()),
}));
const { ReconcileGlobalWorkflow } =
  await import("../workflows/reconcile-global/ReconcileGlobalWorkflow.js");

const sql = readFileSync(
  new URL(
    "../../migrations/domains/0000_foundation/0000_foundation__operations.sql",
    import.meta.url,
  ),
  "utf8",
).split("-- Down Migration")[0]!;
const instanceSql = readFileSync(
  new URL(
    "../../migrations/domains/0000_foundation/0001_foundation__instance.sql",
    import.meta.url,
  ),
  "utf8",
).split("-- Down Migration")[0]!;
const receiptsSql = readFileSync(
  new URL(
    "../../migrations/domains/0000_foundation/0002_foundation__assignment_receipts.sql",
    import.meta.url,
  ),
  "utf8",
).split("-- Down Migration")[0]!;
const scheduleSql = readFileSync(
  new URL(
    "../../migrations/domains/0000_foundation/0003_foundation__schedule.sql",
    import.meta.url,
  ),
  "utf8",
).split("-- Down Migration")[0]!;
const inventorySql = readFileSync(
  new URL(
    "../../migrations/domains/0000_foundation/0004_foundation__applied_commands.sql",
    import.meta.url,
  ),
  "utf8",
).split("-- Down Migration")[0]!;
const term = (value: number | null): GaugeTerm => ({
  unit: "count",
  kind: "GAUGE",
  mode: value == null ? "UNLIMITED" : "HARD",
  value,
});
const projects = "iam.projects";
const orgs = "iam.organizations";
function gauge(
  key: string,
  scope: GaugeDeclaration["scope"],
  value: number | null,
): GaugeDeclaration {
  return {
    key,
    scope,
    unit: "count",
    kind: "GAUGE",
    min: 0,
    max: 100,
    modes: ["HARD", "UNLIMITED"],
    capabilityStatus: "AVAILABLE",
    checkedAt: "create",
    countedAs: "Live and pending",
    default: term(value),
  };
}
function catalog(...extra: GaugeDeclaration[]) {
  registerLimits([
    {
      service: "iam",
      value: [gauge(projects, "organization", 5), gauge(orgs, "instance", null), ...extra],
    },
  ]);
}
let client: PGlite;
let kernel: Kernel;
function open(config: unknown = {}) {
  return new Kernel(
    {} as never,
    { instanceId: "test" } as never,
    drizzle(client) as unknown as NodePgDatabase,
    {} as never,
    config,
  );
}
const operator = { subject: "actor", role: "Owner", roleEpoch: 4 } as OperatorContext;
function apply(
  change: Change,
  proof?: string | null,
  hash: string = JSON.stringify(change),
  actor = operator,
) {
  const ctx: WorkflowExecutionContext = {
    scope: { kind: "instance", instanceId: "test" },
    callerService: "operations",
    commandId: change.kind + ":" + change.commandKey,
    requestHash: hash,
  };
  return kernel.txManager.run(() =>
    kernel.apply({ principal: "operator", operator: actor, change }, ctx, proof),
  );
}
const provision = (target: string, commandKey = target, profileCode = "free") =>
  apply({ kind: "provision", target, profileCode, commandKey });
const cancel = (target: string, commandKey = target) =>
  apply({ kind: "cancel", target, commandKey });
const assignment = (target: string) => ({
  kind: "assign" as const,
  commandKey: randomUUID(),
  target,
  profileCode: "free",
  overrides: [{ key: projects, term: term(8) }],
});
beforeAll(async () => {
  client = new PGlite();
  await client.waitReady;
}, 30000);
beforeEach(async () => {
  catalog();
  await client.exec(
    "drop schema if exists operations cascade;" +
      sql +
      instanceSql +
      receiptsSql +
      scheduleSql +
      inventorySql,
  );
  kernel = open();
});
afterAll(async () => {
  registerLimits([]);
  await client.close();
});

it("SC-ent3 rolls back an invalid first installation and enforces both ceilings", async () => {
  const ceilings = { [orgs]: 10, [projects]: 4 };
  await expect(open({ ceilings }).initialize()).rejects.toThrow("VALUE_ABOVE_CEILING");
  const config = { ceilings, initialLimits: { [orgs]: term(9) } };
  await expect(open(config).initialize()).rejects.toThrow("VALUE_ABOVE_CEILING");
  expect((await client.query("select * from operations.setup")).rows).toHaveLength(0);
  expect((await client.query("select * from operations.profile")).rows).toHaveLength(0);
  await open({ ...config, initialProfile: { [projects]: term(4) } }).initialize();
  expect((await kernel.state("test", "instance")).services[0]!.desired.limits[orgs]).toEqual(
    term(9),
  );
});

it("SC-ent4 preserves operator edits and old versions when new defaults arrive", async () => {
  await kernel.initialize();
  const first = await provision("before");
  await apply({
    kind: "settings",
    target: "instance",
    commandKey: "settings",
    terms: { [orgs]: term(9) },
  });
  await apply({
    kind: "draft",
    target: "free",
    commandKey: "edit",
    terms: { [projects]: term(15) },
  });
  catalog(gauge("iam.seats", "organization", 6), gauge("iam.users", "instance", 3));
  await kernel.initialize();
  await kernel.initialize();
  const current = await provision("after");
  expect(current.profileVersionId).not.toEqual(first.profileVersionId);
  expect(current.iam?.limits).toEqual({ [projects]: term(5), "iam.seats": term(6) });
  expect((await kernel.state("before")).services[0]!.desired.limits).toEqual({
    [projects]: term(5),
  });
  expect((await kernel.state("test", "instance")).services[0]!.desired.limits).toEqual({
    [orgs]: term(9),
    "iam.users": term(3),
  });
  expect((await client.query("select draft,published from operations.profile")).rows).toEqual([
    { draft: { [projects]: term(15), "iam.seats": term(6) }, published: 2 },
  ]);
});

it("SC-ent1 SC-ent2 replays the resolved assignment through domain receipts after a new publication", async () => {
  await kernel.initialize();
  const change = assignment("org");
  const first = await apply(change, null);
  await apply({
    kind: "draft",
    target: "free",
    terms: { [projects]: term(3) },
    commandKey: "edit",
  });
  await apply({ kind: "publish", target: "free", commandKey: "publish" });
  kernel = open();
  expect(await apply(change)).toEqual(first);
  expect((await kernel.state("org")).profile).toMatchObject({
    code: "free",
    version: 1,
    active: true,
  });
  expect((await kernel.state("org")).services[0]!.desired.limits[projects]).toEqual(term(8));
  await expect(apply({ ...change, overrides: [] }, null)).rejects.toMatchObject({
    code: "IDEMPOTENCY_CONFLICT",
  });
});

it("SC-ent9 waits for publications and compacts only the purged assignment", async () => {
  await kernel.initialize();
  const target = randomUUID();
  await provision(target, "setup");
  const change = { ...assignment(target), externalRef: "old-reference" };
  const request = { principal: "operator", operator, change };
  const first = await apply(change, "setup", "assignment-digest");
  const [row] = await kernel.assignments(undefined, 8);
  const settle = () => kernel.txManager.run(() => settleAssignment(kernel, row!));
  expect(await settle()).toBe(false);
  await kernel.initialPublished(first.initial!);
  expect(await settle()).toBe(false);
  await expect(apply(assignment(target), "setup")).rejects.toThrow("PROVISION_CONFLICT");
  expect(await kernel.activate(row!)).toBe(false);
  expect((await deliveryPage(kernel)).some((s) => s.target === target)).toBe(false);
  expect(await terminalAssignment(kernel, request)).toBe(false);
  const pending = await outstandingAssignments(kernel, target);
  expect(pending).toEqual([{ event: first.event, requestHash: "assignment-digest" }]);
  expect(pending[0]!.event.actor).toEqual({ type: "user", id: operator.subject });
  await kernel.txManager.run(() =>
    kernel.commandResults.once(
      { commandId: first.event!.id, requestHash: "assignment-digest" },
      "effect:publish",
      async () => true,
    ),
  );
  const other = assignment(randomUUID());
  await apply(other, null, "other-digest");
  const profiles = await kernel.profiles();
  expect(await settle()).toBe(true);
  kernel = open();
  expect(await submit(kernel, request)).toEqual({ state: "PURGED" });
  await expect(
    submit(kernel, { ...request, change: { ...change, overrides: [] } }),
  ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
  expect(
    await terminalAssignment(kernel, { ...request, operator: { ...operator, subject: "other" } }),
  ).toBe(false);
  expect(await kernel.profiles()).toEqual(profiles);
  expect(await kernel.state(target)).toEqual({ profile: undefined, services: [] });
  expect((await kernel.state(other.target)).profile?.active).toBe(true);
  const receipts = await client.query(
    "select r.result from operations.command_result r join operations.assignment_command c using(command_id) where c.target=$1 and r.operation='mutate'",
    [target],
  );
  expect(receipts.rows).toHaveLength(2);
  for (const receipt of receipts.rows) {
    expect(receipt).toEqual({ result: { value: { state: "PURGED" }, dates: [] } });
  }
  await expect(apply(assignment(target), "setup")).rejects.toThrow("PROVISION_CONFLICT");
});

it.each(["purging", "closed"] as const)(
  "SC-enta SC-entb fences delayed writes and recovers publication starting from %s",
  async (firstStatus) => {
    const eventType = "operations.entitlementsApplied";
    registerAuditContract(eventType, { service: "operations", scope: "ORGANIZATION" });
    await kernel.initialize();
    const target = randomUUID();
    const proof = randomUUID();
    await provision(target, proof);
    const change = assignment(target);
    const request = { principal: "operator", operator, change };
    const saved = await apply(change, proof);
    const [stale] = await kernel.assignments(undefined, 8);
    let status: "purging" | "closed" = firstStatus;
    let unavailable = true;
    const call = jest.fn(async (name: string, input: unknown) => {
      if (name === "iam.entitlementTarget") {
        return { status, activated: true, provision: proof };
      }
      if (name === "iam.installInstanceSettings") {
        return input;
      }
      return { installed: input, observations: [] };
    });
    const deliveryAtPublish: boolean[] = [];
    const runWorkflow = jest.fn(
      async (
        _name: string,
        event: { emitKey: string },
        _key: unknown,
        options: { workflowId: string },
      ) => {
        deliveryAtPublish.push((await deliveryPage(kernel)).some((s) => s.target === target));
        if (event.emitKey === saved.event!.id && unavailable) {
          throw Error("publication failed");
        }
        return {
          eventType,
          ...publicationIdentity({
            parentWorkflowId: options.workflowId,
            organizationId: target,
            emitKey: event.emitKey,
            eventType,
          }),
        };
      },
    );
    const worker = new ReconcileGlobalWorkflow({ call, runWorkflow } as never, kernel);
    if (status === "purging") {
      await worker.run();
      expect(runWorkflow).not.toHaveBeenCalled();
      expect(await kernel.activate(stale!)).toBe(false);
      await expect(apply(assignment(target), proof)).rejects.toThrow("PROVISION_CONFLICT");
      status = "closed";
    }
    await worker.run();
    expect((await kernel.state(target)).profile).toMatchObject({
      active: false,
      activationError: "PUBLICATION_UNAVAILABLE",
    });
    expect(await kernel.activate(stale!)).toBe(false);
    await expect(apply(assignment(target), proof)).rejects.toThrow("PROVISION_CONFLICT");
    await expect(cancel(target, proof)).rejects.toThrow("PROVISION_MISMATCH");
    expect(await terminalAssignment(kernel, request)).toBe(false);
    expect(await outstandingAssignments(kernel, target)).toHaveLength(1);
    expect(call).not.toHaveBeenCalledWith("iam.installPolicy", expect.objectContaining({ target }));

    unavailable = false;
    await worker.run();
    const attempts = runWorkflow.mock.calls;
    expect(deliveryAtPublish).toEqual([false, false, false]);
    expect(attempts.map(([, event]) => event.emitKey)).toEqual([
      saved.initial!.id,
      saved.event!.id,
      saved.event!.id,
    ]);
    const workflowId = runtime.buildIdempotencyKey("events.emit", {
      source: "workflow",
      workflowId: saved.event!.id,
      stepId: "publish",
      organizationId: target,
    });
    expect(attempts[1]).toEqual([
      "events.emit",
      expect.objectContaining({ actor: saved.event!.actor, commandId: saved.event!.id }),
      expect.objectContaining({ source: "content", onFailed: "restart", resourceId: workflowId }),
      expect.objectContaining({ workflowId }),
    ]);
    expect(attempts[2]).toEqual(attempts[1]);
    expect(await submit(kernel, request)).toEqual({ state: "PURGED" });
    expect(await kernel.state(target)).toEqual({ profile: undefined, services: [] });
  },
);

it("SC-ent5 SC-ent6 binds early activation and pending publication to the original provision", async () => {
  await kernel.initialize();
  const target = "pending";
  await provision(target, "initial");
  const change = assignment(target);
  await expect(apply(change)).rejects.toThrow("INVALID_TARGET");
  await expect(apply(change, "foreign")).rejects.toThrow("PROVISION_CONFLICT");
  const result = await apply(change, "initial");
  expect(result.initial).toMatchObject({
    id: "provision:initial",
    payload: { organizationId: target, commandKey: "initial" },
  });
  expect(result.event?.payload.commandKey).toBe(change.commandKey);
  expect((await kernel.state(target)).profile?.active).toBe(true);
  await kernel.initialPublished(result.initial!);
  expect((await kernel.assignments(undefined, 8))[0]!.initial_event).toBeNull();
  await expect(cancel(target, "initial")).rejects.toThrow("PROVISION_MISMATCH");
});

it("SC-ent6 cancellation before assignment fences late provisioning and drops unpublished events", async () => {
  await kernel.initialize();
  expect((await provision("refused", "offer", "draft")).rejection).toBe("UNKNOWN_PROFILE");
  await cancel("refused", "offer");
  await cancel("refused", "offer");
  await expect(provision("refused", "late")).rejects.toThrow("PROVISION_CONFLICT");
  await provision("cancelled");
  await cancel("cancelled");
  expect(await kernel.assignments(undefined, 8)).toEqual([]);
  expect(
    (await client.query("select target from operations.assignment where initial_event is not null"))
      .rows,
  ).toEqual([]);
});

it("SC-ent7 records the original role and one application per policy change", async () => {
  await kernel.initialize();
  const commands: Change[] = [
    { kind: "draft", target: "free", commandKey: "edit", terms: { [projects]: term(9) } },
    { kind: "publish", target: "free", commandKey: "publish" },
    { kind: "settings", target: "instance", commandKey: "save", terms: { [orgs]: term(10) } },
  ];
  for (const change of commands) {
    const first = await apply(change);
    expect(first.fact).toMatchObject({ actor: "actor", role: "Owner", roleEpoch: 4 });
    expect(
      await apply(change, undefined, undefined, { ...operator, role: "Support", roleEpoch: 5 }),
    ).toEqual(first);
  }
  expect((await client.query("select * from operations.command_result")).rows).toHaveLength(3);
  expect((await client.query("select * from operations.profile_version")).rows).toHaveLength(2);
});

it("SC-dlv2 SC-dlv5 never refreshes an older observation or resurrects a retired target", async () => {
  await kernel.initialize();
  const state = async () => (await kernel.state("test", "instance")).services[0]!;
  const installed = (await state()).desired;
  const observedAt = "2026-01-01T10:00:00.000Z";
  const sample = { key: orgs, target: "member", revision: 4, value: 0, reserved: 0, observedAt };
  const send = (observations: (typeof sample)[], completeRevision?: number) =>
    kernel.txManager.run(() =>
      acknowledge(kernel, installed, { installed, observations, completeRevision }),
    );
  expect((await state()).observations).toMatchObject([
    { value: null, observedAt: null, available: false, stale: true },
  ]);
  await send([sample], 4);
  await send([{ ...sample, revision: 3, value: 1, observedAt: "2026-02-01T11:00:00.000Z" }], 3);
  await send([]);
  expect((await state()).observations).toMatchObject([{ value: 0, observedAt }]);
  await expect(send([{ ...sample, value: 9 }], 4)).rejects.toThrow("REPORT_CONFLICT");
  await failDelivery(kernel, installed, "DELIVERY_UNAVAILABLE");
  expect((await state()).observations).toMatchObject([
    { value: 0, observedAt, available: false, stale: true },
  ]);
  await send([], 5);
  await send([sample], 4);
  expect((await state()).observations).toMatchObject([{ value: null, observedAt: null }]);
});

it("SC-dlv3 removes a closed target from delivery, including during pending publication", async () => {
  await kernel.initialize();
  await provision("closing");
  const [row] = await kernel.assignments(undefined, 8);
  const active = async () => (await deliveryPage(kernel)).some((s) => s.target === "closing");
  expect(await active()).toBe(false);
  await kernel.activationError(row!, "ACTIVATION_UNAVAILABLE");
  expect((await kernel.state("closing")).profile?.activationError).toBe("ACTIVATION_UNAVAILABLE");
  await kernel.activate(row!);
  expect(await active()).toBe(true);
  expect((await kernel.state("closing")).profile?.activationError).toBeNull();
  await kernel.activationError(row!, "PUBLICATION_UNAVAILABLE", true);
  expect(await active()).toBe(false);
  expect((await kernel.assignments(undefined, 8))[0]!.initial_event).toBeTruthy();
  await kernel.retire(row!);
  expect((await kernel.assignments(undefined, 8))[0]!.initial_event).toBeTruthy();
  await kernel.initialPublished(row!.initial_event!);
  expect(await kernel.txManager.run(() => settleAssignment(kernel, row!))).toBe(true);
  expect(await kernel.assignments(undefined, 8)).toEqual([]);
  expect(await active()).toBe(false);
});

it("SC-dlv4 a late failure or confirmation cannot replace a newer desired snapshot", async () => {
  await kernel.initialize();
  const state = async () => (await kernel.state("test", "instance")).services[0]!;
  const old = (await state()).desired;
  await apply({
    kind: "settings",
    target: "instance",
    commandKey: "settings",
    terms: { [orgs]: term(8) },
  });
  await failDelivery(kernel, old, "DELIVERY_UNAVAILABLE");
  await kernel.txManager.run(() => acknowledge(kernel, old, { installed: old, observations: [] }));
  expect(await state()).toMatchObject({
    error: null,
    desired: { revision: 2 },
    installed: null,
    lag: 2,
  });
});

function instanceCommand(change: InstanceChange, commandId: string = randomUUID()) {
  const ctx: WorkflowExecutionContext = {
    scope: { kind: "instance", instanceId: "test" },
    callerService: "operations",
    commandId,
    requestHash: JSON.stringify(change),
  };
  return kernel.txManager.run(() => applyInstance(kernel, ctx, { change, operator }));
}

it("SC-f8op SC-h8ap keeps MFA changes, application identity and confirmations separate on retry", async () => {
  await kernel.initialize();
  const first = (await pendingInstance(kernel))[0]!;
  await recordInstanceDelivery(kernel, first, { revision: 1 });
  const { maintenance: _maintenance, banner: _banner, ...settings } = initialInstancePolicy;
  const command: InstanceChange = {
    kind: "updateInstanceSettings",
    settings: { ...settings, requireMfa: true },
  };
  const id = randomUUID();
  const changed = await instanceCommand(command, id);
  expect(changed.fact.requireMfa).toEqual({ before: false, after: true });
  expect(await instanceCommand(command, id)).toEqual(changed);
  const receipts = await client.query(
    "SELECT command_id, command, application_sequence, positions FROM operations.applied_commands",
  );
  expect(receipts.rows).toEqual([
    {
      command_id: id,
      command: command.kind,
      application_sequence: changed.fact.application.applicationSequence,
      positions: [0],
    },
  ]);
  const next = (await pendingInstance(kernel))[0]!;
  await recordInstanceDelivery(kernel, next, { error: "IAM_UNAVAILABLE" });
  expect((await readInstance(kernel)).installed?.settings.requireMfa).toBe(false);
  await recordInstanceDelivery(kernel, next, { revision: 2 });
  expect((await readInstance(kernel)).installed?.settings.requireMfa).toBe(true);
  expect((await instanceCommand(command)).fact.requireMfa).toBeUndefined();
  const relaxed = await instanceCommand({ kind: "updateInstanceSettings", settings });
  expect(relaxed.fact.requireMfa).toEqual({ before: true, after: false });
});

it("SC-is12 keeps desired settings separate from IAM confirmation across restarts and stale replies", async () => {
  await kernel.initialize();
  const first = (await pendingInstance(kernel))[0]!;
  const { maintenance: _maintenance, banner: _banner, ...settings } = initialInstancePolicy;
  const command: InstanceChange = {
    kind: "updateInstanceSettings",
    settings: { ...settings, registration: "CLOSED" },
  };
  const input = randomUUID();
  expect((await instanceCommand(command, input)).revision).toBe(2);
  expect((await instanceCommand(command, input)).revision).toBe(2);
  await recordInstanceDelivery(kernel, first, { revision: 1 });
  expect((await readInstance(kernel)).installed).toBeNull();
  const [second] = await pendingInstance(kernel);
  const stale = await deliverInstance(
    {
      call: async () => ({ instance: "test", revision: 1, settings: initialInstancePolicy }),
    } as never,
    second!,
  );
  expect(stale).toEqual({ error: "INSTALLATION_NOT_CONFIRMED" });
  await recordInstanceDelivery(kernel, second!, stale);
  await instanceCommand({ kind: "setMaintenance", maintenance: true, banner: "Service window" });
  kernel = open();
  await kernel.initialize();
  await recordInstanceDelivery(kernel, second!, { revision: 2 });
  const { desired, installed } = await readInstance(kernel);
  expect(installed).toBeNull();
  expect(desired).toMatchObject({
    revision: 3,
    settings: { registration: "CLOSED", maintenance: true, banner: "Service window" },
  });
  const [latest] = await pendingInstance(kernel);
  const success = await deliverInstance({ call: async () => desired } as never, latest!);
  await recordInstanceDelivery(kernel, latest!, success);
  await recordInstanceDelivery(kernel, latest!, { error: "IAM_UNAVAILABLE" });
  expect(await readInstance(kernel)).toMatchObject({ desired, installed: desired, error: null });
  expect(await pendingInstance(kernel)).toEqual([]);
  await expect(
    instanceCommand({ kind: "setMaintenance", maintenance: true, banner: "" }),
  ).rejects.toThrow();
  expect((await readInstance(kernel)).desired).toEqual(desired);
});

it("SC-is13 hands only due notices to IAM and records a matching audience receipt exactly once", async () => {
  await kernel.initialize();
  await recordInstanceDelivery(kernel, (await pendingInstance(kernel))[0]!, { revision: 1 });
  const command: InstanceChange = {
    kind: "scheduleInstanceNotice",
    subject: "Service update",
    text: "The service is ready.",
    sendAt: "2001-01-01T00:00:00.000Z",
  };
  const key = randomUUID();
  const { noticeId } = await instanceCommand(command, key);
  expect((await instanceCommand(command, key)).noticeId).toBe(noticeId);
  await instanceCommand({ ...command, sendAt: "2099-01-01T00:00:00.000Z" });
  expect(await listNotices(kernel)).toHaveLength(2);
  const due = await pendingInstance(kernel);
  expect(due).toHaveLength(1);
  const notice = due[0]!;
  const accept = (id: string) =>
    deliverInstance({ call: async () => ({ id, recipients: 5 }) } as never, notice);
  expect(await accept(randomUUID())).toEqual({ error: "NOTICE_NOT_CONFIRMED" });
  await recordInstanceDelivery(kernel, notice, await accept(noticeId!));
  await recordInstanceDelivery(kernel, notice, { error: "IAM_UNAVAILABLE" });
  expect(await pendingInstance(kernel)).toEqual([]);
  expect((await listNotices(kernel)).find((row) => row.id === noticeId)).toMatchObject({
    recipients: 5,
    error: null,
  });
});

const exportKey = "reports.exports";
const fileKey = "media.maxFileBytes";
const maximum = (value: number) => ({ kind: "MAX", unit: "bytes", mode: "HARD", value }) as const;
const gate = (value: boolean) => ({ kind: "GATE", value }) as const;

function expanded() {
  registerLimits([
    { service: "iam", value: [gauge(projects, "organization", 5), gauge(orgs, "instance", null)] },
    {
      service: "reports",
      value: [
        {
          key: exportKey,
          kind: "GATE",
          scope: "organization",
          checkedAt: "export",
          capabilityStatus: "AVAILABLE",
          default: gate(false),
        },
      ],
    },
    {
      service: "media",
      value: [
        {
          key: fileKey,
          kind: "MAX",
          scope: "project",
          checkedAt: "upload",
          unit: "bytes",
          modes: ["HARD"],
          min: 1,
          max: 100,
          capabilityStatus: "AVAILABLE",
          defaultCeiling: 50,
          default: maximum(50),
        },
      ],
    },
  ]);
}

it("SC-s8ch rejects invalid bounds, nonboolean gates and overrides above a lowered parser ceiling", async () => {
  expanded();
  kernel = open({ ceilings: { [fileKey]: 20 } });
  await expect(open({ ceilings: { [exportKey]: 1 } }).initialize()).rejects.toThrow(
    "UNKNOWN_LIMIT",
  );
  await kernel.initialize();
  const free = (await kernel.profiles()).versions[0]!.terms;
  expect(free[fileKey]).toEqual(maximum(20));
  const draft = (input: unknown) =>
    apply({ kind: "draft", target: "paid", commandKey: randomUUID(), terms: input });
  await expect(draft({ ...free, [exportKey]: { kind: "GATE", value: 1 } })).rejects.toThrow(
    "INVALID_LIMIT",
  );
  await expect(draft({ ...free, [fileKey]: maximum(0) })).rejects.toThrow("INVALID_LIMIT");
  await draft({ ...free, [fileKey]: maximum(21) });
  await expect(apply({ kind: "publish", commandKey: "publish", target: "paid" })).rejects.toThrow(
    "VALUE_ABOVE_CEILING",
  );
  await expect(
    apply(
      {
        ...assignment("org"),
        overrides: [{ key: fileKey, projectId: randomUUID(), term: maximum(21) }],
      },
      null,
    ),
  ).rejects.toThrow("VALUE_ABOVE_CEILING");
  expect((await kernel.profiles()).versions).toHaveLength(1);
});

it("SC-s8dp SC-q6gu keeps service delivery independent while installed values switch offline", async () => {
  expanded();
  kernel = open();
  await kernel.initialize();
  const target = randomUUID();
  await apply({ ...assignment(target), overrides: [] }, null);
  const old = await kernel.state(target);
  const confirm = (installed: Snapshot, unavailableKeys: string[] = []) =>
    kernel.txManager.run(() =>
      acknowledge(kernel, installed, { installed, observations: [], unavailableKeys }),
    );
  for (const { desired } of old.services) {
    await confirm(desired);
  }
  const free = (await kernel.profiles()).versions[0]!.terms;
  await apply({
    kind: "draft",
    target: "paid",
    commandKey: "draft",
    terms: { ...free, [fileKey]: maximum(30), [projects]: term(10) },
  });
  await apply({ kind: "publish", target: "paid", commandKey: "pub" });
  const switchAt = Date.now() + 60_000;
  const effectiveAt = fromEpochMilliseconds(switchAt);
  const expiresAt = fromEpochMilliseconds(switchAt + 5_000);
  const projectId = randomUUID();
  await apply(
    {
      ...assignment(target),
      overrides: [
        { key: fileKey, projectId, expiresAt, term: maximum(15) },
        { key: exportKey, expiresAt, term: gate(true) },
      ],
    },
    null,
  );
  const change = { ...assignment(target), profileCode: "paid", effectiveAt, overrides: [] };
  const receipt = await apply(change, null);
  expect(receipt.event?.payload.effectiveAt).toEqual(effectiveAt);
  expect(await apply(change, null)).toEqual(receipt);
  const state = await kernel.state(target);
  expect(state.profile?.code).toBe("free");
  expect(state.profile?.scheduled[0]).toMatchObject({ profileCode: "paid", version: 1 });
  const snapshot = (service: string) =>
    state.services.find((s) => s.desired.service === service)!.desired;
  const media = snapshot("media");
  const reports = snapshot("reports");
  await confirm(media);
  await confirm(reports);
  await failDelivery(kernel, snapshot("iam"), "OFFLINE");
  const delivery = (await kernel.state(target)).services;
  expect(delivery.find((s) => s.desired.service === "iam")).toMatchObject({
    error: "OFFLINE",
    lag: 1,
  });
  expect(delivery.find((s) => s.desired.service === "media")).toMatchObject({
    lag: 0,
    effective: { limits: { [fileKey]: maximum(50) } },
    observations: [],
  });
  const files = new LimitsService("media");
  const exports = new LimitsService("reports");
  expect(files.evaluate(media, fileKey, "other", switchAt)).toEqual(maximum(30));
  expect(files.evaluate(media, fileKey, projectId, switchAt)).toEqual(maximum(15));
  expect(files.evaluate(media, fileKey, projectId, switchAt + 5_000)).toEqual(maximum(30));
  expect(exports.evaluate(reports, exportKey, undefined, switchAt)).toEqual(gate(true));
  expect(exports.evaluate(reports, exportKey, undefined, switchAt + 5_000)).toEqual(gate(false));
  await confirm(snapshot("iam"), [projects]);
  expect((await kernel.state(target)).services[0]!.unavailableKeys).toEqual([projects]);
  await confirm(snapshot("iam"));
  expect((await kernel.state(target)).services[0]).toMatchObject({
    lag: 0,
    error: null,
    unavailableKeys: [],
  });
});

it("SC-s8ch replaces only the overlapping key and target, retaining unrelated exceptions", async () => {
  expanded();
  kernel = open();
  await kernel.initialize();
  const target = randomUUID(),
    first = randomUUID(),
    second = randomUUID();
  await apply({ ...assignment(target), overrides: [] }, null);
  const t = Date.now() + 60_000;
  const effectiveAt = fromEpochMilliseconds(t);
  const expiresAt = fromEpochMilliseconds(t + 10_000);
  const input = (projectId: string, value: number) => ({
    key: fileKey,
    projectId,
    term: maximum(value),
    expiresAt,
  });
  await apply(
    { ...assignment(target), effectiveAt, overrides: [input(first, 20), input(second, 30)] },
    null,
  );
  const overlap = {
    ...assignment(target),
    effectiveAt: fromEpochMilliseconds(t + 2000),
    overrides: [input(first, 10)],
  };
  await expect(apply(overlap, null)).rejects.toThrow("PENDING_CHANGE_CONFLICT");
  await apply({ ...overlap, replacePending: true, commandKey: randomUUID() }, null);
  const state = await kernel.state(target);
  const next = state.services.find((s) => s.desired.service === "media")!.desired;
  const files = new LimitsService("media");
  expect(files.evaluate(next, fileKey, first, t)).toEqual(maximum(50));
  expect(files.evaluate(next, fileKey, first, t + 2000)).toEqual(maximum(10));
  expect(files.evaluate(next, fileKey, second, t + 2000)).toEqual(maximum(30));
  expect(files.evaluate(next, fileKey, second, t + 10000)).toEqual(maximum(50));
});

it("SC-s8ch detects a scheduled return to the current version with overrides", () => {
  const now = Date.parse("2031-02-01T00:00:00Z");
  const free = { id: "free-v1", code: "free", version: 1, terms: {} };
  const paid = { ...free, id: "paid-v1", code: "paid" };
  const first = fromEpochMilliseconds(now + 1000);
  const second = fromEpochMilliseconds(now + 2000);
  const plan = assign(
    { profile: free, overrides: [], scheduled: [] },
    paid,
    [{ key: projects, term: term(10) }],
    first,
    false,
    now,
  );
  const edits = [{ key: exportKey, term: gate(true) }];
  expect(() => assign(plan, free, edits, second, false, now)).toThrow("PENDING_CHANGE_CONFLICT");
  const next = assign(plan, free, edits, second, true, now);
  expect(planAt(next, now + 2000)).toEqual({ profile: free, overrides: edits, scheduled: [] });
});

it("SC-tm16 keeps adjacent transitions in a snapshot until their exact instants", () => {
  expanded();
  const now = Date.parse("2031-02-01T00:00:00Z");
  const profile = { id: "free-v1", code: "free", version: 1, terms: {} };
  const effectiveAt = "2031-02-01T00:00:00.000001Z";
  const expiresAt = "2031-02-01T00:00:00.000002Z";
  const plan = assign(
    { profile, overrides: [], scheduled: [] },
    profile,
    [{ key: exportKey, term: gate(true), expiresAt }],
    effectiveAt,
    false,
    now,
  );
  expect(planAt(plan, now).overrides).toHaveLength(0);
  const snapshots = compileSnapshots("organization", "org", plan);
  const snapshot = snapshots[exportKey.split(".")[0]!]!;
  expect(snapshot.schedule?.map((row) => row.effectiveAt)).toEqual([effectiveAt, expiresAt]);
  expect(planAt(plan, now + 1).overrides).toHaveLength(0);
});

it("SC-s8ch keeps the original expiry when editing a different key and supports explicit removal", () => {
  const now = Date.parse("2031-02-01T00:00:00Z");
  const until = "2031-02-02T00:00:00Z";
  const version = { id: "free-v1", code: "free", version: 1, terms: {} };
  const timed = { key: exportKey, term: gate(true), expiresAt: until };
  const permanent = { key: projects, term: term(5) };
  const original = { profile: version, overrides: [timed, permanent], scheduled: [] };
  const first = assign(original, version, [timed], "IMMEDIATE", false, now, true);
  expect(first.overrides).toEqual([timed]);
  expect(() => assign(first, version, [], "IMMEDIATE", false, now, true)).toThrow(
    "PENDING_CHANGE_CONFLICT",
  );
  expect(assign(first, version, [], "IMMEDIATE", true, now, true).overrides).toEqual([]);
  const switchAt = now + 1000;
  const changed = assign(
    original,
    version,
    [timed],
    fromEpochMilliseconds(switchAt),
    false,
    now,
    true,
  );
  expect(planAt(changed, switchAt - 1).overrides.map((o) => o.key)).toEqual([exportKey, projects]);
  expect(planAt(changed, switchAt).overrides).toEqual([timed]);
  const upgraded = { ...version, id: "free-v2", version: 2 };
  const moved = assign(first, upgraded, [], fromEpochMilliseconds(switchAt), false, now, true);
  expect(planAt(moved, switchAt)).toMatchObject({ profile: upgraded, overrides: [timed] });
  const next = assign(first, upgraded, [timed], until, false, now, true);
  expect(planAt(next, Date.parse(until))).toMatchObject({ profile: { version: 2 }, overrides: [] });
});

it("SC-s8ch returns only the public receipt and preserves definitive failures across the broker", async () => {
  const broker = { runWorkflow: jest.fn<(...args: unknown[]) => Promise<unknown>>() };
  const k = open({ integrations: ["billing"] });
  Object.assign(k, { broker });
  await k.initialize();
  const api = new OperationsActions(broker as never, k);
  const target = randomUUID(),
    profileVersionId = randomUUID();
  const input = {
    organizationId: target,
    profileCode: "free",
    reason: "Renewal",
    commandKey: "remote",
  };
  const ctx = { caller: { kind: "action", service: "billing" } } as const;
  const apply = () => api.apply(input, ctx as runtime.BrokerCallContext);
  broker.runWorkflow.mockResolvedValueOnce({
    kind: "assign",
    target,
    profileVersionId,
    event: { actor: "private" },
  });
  expect(await apply()).toEqual({ kind: "assign", target, profileVersionId });
  expect(broker.runWorkflow.mock.calls[0]![0]).toBe("operations.dispatchAssignmentGlobal");
  for (const [message, code] of [
    ["UNKNOWN_PROFILE", "UNKNOWN_PROFILE"],
    ["INVALID_LIMIT: reports.exports", "INVALID_LIMIT"],
  ]) {
    broker.runWorkflow.mockRejectedValueOnce({ message, retryable: false });
    await expect(apply()).rejects.toMatchObject({ name: "KernelError", code, retryable: false });
  }
  const unknown = { outcome: "unknown", code: "FORBIDDEN", message: "Timeout" };
  broker.runWorkflow.mockRejectedValueOnce(unknown);
  await expect(apply()).rejects.toBe(unknown);
});
