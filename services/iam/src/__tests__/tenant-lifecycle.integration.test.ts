import { epochMicroseconds } from "@zaytra/drizzle-query";
import { setServiceDeclarations } from "@zaytra/service-config";
import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import { randomUUID } from "node:crypto";
import { decodeJwt } from "jose";
import { sql } from "drizzle-orm";
import {
  ActionRegistry,
  CommandResults,
  ServiceBroker,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import { accountExecution } from "./support/workflowExecution.js";
import * as platform from "@zaytra/service-config/platform";
import * as contracts from "../services/lifecycle/contracts.js";
import type { LifecycleInput, Change } from "../services/lifecycle/contracts.js";
import type { Job, Phase } from "../services/lifecycle/purge.js";
import type { Fact } from "../services/lifecycle/transitions.js";
import type { AuthServer } from "./support/realmHttp.js";
import { bootstrapOperator, operatorProfile } from "../repositories/user/operatorAccess.js";
import { initialInstancePolicy } from "@zaytra/service-config/platform";
import { OrganizationUpdateResultRepository } from "../repositories/organization/OrganizationUpdateResultRepository.js";
import { organizationUpdateOutcome } from "../authorization/organizationUpdateOutcome.js";
import { ApplicationAuthConfigurationRepository } from "../repositories/ApplicationAuthConfigurationRepository.js";
import { iamTransactions } from "../infrastructure/db/database.js";
import {
  acceptNotice,
  currentSettings,
  installSettings,
} from "../repositories/organization/instance.js";
import { claimSystemMail, sendSystemMail } from "../services/SystemMail.js";
import { admission } from "../repositories/lifecycle/admission.js";
import { organizationStates, projectStates } from "../repositories/lifecycle/states.js";
import { dueRequests, purgeStep } from "../services/lifecycle/purge.js";
import { expire } from "./support/deletion.js";
import { contend, seed, storage } from "./support/rbacStorage.js";
import { realmDatabase, platformSettings, type RealmDatabase } from "./support/realmDatabase.js";

let contactGranted = false;
let moduleInstalled = false;
jest.unstable_mockModule("@zaytra/service-config/platform", () => ({
  ...platform,
  loadAdminExtensions: () =>
    moduleInstalled
      ? [
          {
            owner: { kind: "service", code: "billing" },
            extension: {
              billingRecovery: { balance: "recoveryBalance", payment: "recoveryPayment" },
            },
          },
        ]
      : [],
}));
jest.unstable_mockModule("../services/lifecycle/contracts.js", () => ({
  ...contracts,
  billingContactGranted: () => contactGranted,
  billingService: () => "billing",
}));
const { IamBrokerActions } = await import("../actions/index.js");
const { Kernel } = await import("../kernel/Kernel.js");
const { applyLifecycle, settleLifecycle } = await import("../services/lifecycle/application.js");
const { operatorHold } = await import("../services/lifecycle/holdAuthority.js");
const { authorizeRecovery, recoverPayment, recoveryOperation, RecoveryDenied } =
  await import("../services/lifecycle/paymentRecovery.js");
const { submitLifecycle } = await import("../services/lifecycle/commands.js");
const { oauth, random, realmHttp } = await import("./support/realmHttp.js");

const url = process.env.IAM_REALM_TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;
jest.setTimeout(30000);

integration("Tenant lifecycle on PostgreSQL", () => {
  let db: RealmDatabase;
  let server: AuthServer;
  let operator: Extract<contracts.Authority, { kind: "operator" }>;
  const registry = new ActionRegistry();
  const iam = new ServiceBroker(registry, { serviceName: "iam" });
  const billing = new ServiceBroker(registry, { serviceName: "billing" });
  const other = new ServiceBroker(registry, { serviceName: "other" });
  const published: Fact[] = [];

  // Use real broker caller bindings and database steps. Only the DBOS transport
  // and publication acknowledgement are replaced in this fixture.
  const enqueue = jest.fn(async (_operation: string, input: LifecycleInput) => {
    const { kernel } = server;
    const tx = kernel.repository.txManager;
    const ctx: WorkflowExecutionContext = {
      callerService: "iam",
      scope: { kind: "instance", instanceId: "test" },
      commandId: input.scopedKey,
      requestHash: input.digest,
    };
    const decision = await tx.run(() => applyLifecycle(kernel, input, ctx));
    if (decision.fact) {
      published.push(decision.fact);
      await tx.run(() => settleLifecycle(kernel, input.scopedKey));
    }
    return decision.result;
  });
  const change = (input: Change, key = randomUUID() as string) =>
    submitLifecycle(server.kernel, operator, input, key);
  const step = (job: Job, phase: Phase) =>
    server.kernel.repository.txManager.run(() =>
      purgeStep(server.kernel, { job, phase, purgeId: job.requestId }),
    );
  const acknowledge = (job: Job, ...effects: string[]) =>
    server.kernel.repository.txManager.run(async () => {
      for (const effect of effects) {
        await server.kernel.repository.commandResults.once(
          { commandId: job.requestId, requestHash: "purge" },
          "effect:" + effect,
          async () => true,
        );
      }
    });

  beforeAll(async () => {
    setServiceDeclarations([]);
    db = await realmDatabase(url!);
    const ops = {
      clientSecret: random(),
      callbackUrls: ["https://ops.example.test/api/auth/callback"],
    };
    server = await realmHttp(db, {
      settings: { ...platformSettings(), ops },
      delivery: { available: async () => true, enqueue: async () => {} },
    });
    const password = random();
    const email = "lifecycle@example.test";
    const tenant = await oauth(server.app, server.platform).signIn(email, password, true);
    const subject = decodeJwt(tenant.access_token).sub!;
    await db.pool.query("UPDATE iam.auth_user SET email_verified=true WHERE id=$1", [subject]);
    const tx = server.kernel.repository.txManager;
    await bootstrapOperator(tx, subject, "fixture");
    const client = oauth(server.app, {
      ...server.platform,
      base: "/auth/ops",
      clientId: "zaytra-ops",
      resource: "urn:zaytra:ops",
      authorization: "Basic " + Buffer.from("zaytra-ops:" + ops.clientSecret).toString("base64"),
      redirect: ops.callbackUrls[0]!,
    });
    const session = await client.signIn(email, password);
    const token = await server.kernel.applicationTokenValidation.validateOperatorAccessToken(
      session.access_token,
    );
    if (token.status !== "active") {
      throw Error("Missing operator grant");
    }
    operator = {
      kind: "operator",
      mode: "OPERATOR",
      subject,
      sessionId: token.sessionId,
      roleEpoch: (await operatorProfile(db.db, subject))!.epoch,
      admittedAt: Date.now(),
      grant: {
        id: token.tokenFamilyId,
        scopes: token.scopes,
        expiresAt: Number(epochMicroseconds(token.expiresAt) / 1000n),
        expirySource: token.expirySource,
      },
    };
    Object.assign(server.kernel.repository, { commandResults: new CommandResults("iam", tx) });
    Object.assign(server.kernel, { getServices: () => ({ broker: iam }) });
    jest.spyOn(Kernel, "getInstance").mockReturnValue(server.kernel);
    jest.spyOn(iam, "runWorkflow").mockImplementation(enqueue as never);
    new IamBrokerActions(iam).onModuleInit();
  });
  afterAll(async () => {
    jest.restoreAllMocks();
    await server?.close();
    await db?.close();
  });

  it("SC-is13 reuses an acknowledged audience and dispatches each notice through platform mail", async () => {
    const input = {
      instance: "test",
      id: randomUUID(),
      subject: "Maintenance",
      text: "Window complete",
      sendAt: "2000-01-01T00:00:00.000Z",
    };
    const accept = (change = {}) =>
      db.db.transaction((tx) => acceptNotice(tx, { ...input, ...change }));
    await expect(accept({ sendAt: "2099-01-01T00:00:00.000Z" })).rejects.toThrow("INVALID_NOTICE");
    const receipt = await accept();
    expect(receipt.recipients).toBeGreaterThan(0);
    expect(await accept()).toEqual(receipt);
    await expect(accept({ text: "Different" })).rejects.toThrow("INVALID_NOTICE");
    const rows = (
      await db.pool.query("SELECT id,user_id FROM iam.system_mail WHERE notice_id=$1", [input.id])
    ).rows;
    expect(rows).toHaveLength(receipt.recipients);
    const mail = rows.find((row) => row.user_id === operator.subject);
    const delivery = (await claimSystemMail(db.db, 3)).find((row) => row.id === mail.id)!;
    expect(await sendSystemMail(db.db, undefined, delivery)).toBe("retry");
    const send = jest.fn(async () => {});
    expect(await sendSystemMail(db.db, { send }, delivery)).toBe("sent");
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        recipient: "lifecycle@example.test",
        purpose: "notice",
        notice: { subject: input.subject, text: input.text },
      }),
    );
  });

  it("SC-tl11 SC-tl12 derives and isolates both layers, a project hold, and late schedule ticks", async () => {
    const { org: organizationId, p: projectId, q, other: unrelated } = await seed(db.db);
    await db.db.execute(sql`UPDATE iam.project SET status='inactive' WHERE id=${projectId}`);
    const target = { organizationId };
    const project = { organizationId, projectId };
    const input = { ...target, reason: "review", commandKey: "same" };
    const begin = published.length;
    for (const operation of ["iam.setHold", "iam.clearHold"]) {
      await expect(billing.call(operation, { ...input, source: "OPERATOR" })).rejects.toThrow();
      await expect(other.call(operation, input)).rejects.toThrow();
      await expect(iam.call(operation, input)).rejects.toThrow();
    }
    await expect(other.call("iam.listOrganizationStates", target)).rejects.toThrow();
    await expect(billing.call("iam.setHold", { ...input, projectId })).rejects.toThrow();
    expect(published).toHaveLength(begin);
    expect(await billing.call("iam.setHold", input)).toMatchObject({
      source: "BILLING",
      generation: 1,
    });
    expect(
      await operatorHold(iam, operator, { ...target, kind: "setHold", reason: "support" }, "same"),
    ).toMatchObject({ source: "OPERATOR", generation: 1 });
    const page = await billing.call<Awaited<ReturnType<typeof organizationStates>>>(
      "iam.listOrganizationStates",
      target,
    );
    expect(page.items[0]!.holds).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source: "OPERATOR", active: true }),
        expect.objectContaining({ source: "BILLING", active: true }),
      ]),
    );
    expect(
      await operatorHold(
        iam,
        operator,
        { ...project, kind: "setHold", reason: "isolated" },
        "same",
      ),
    ).toMatchObject({ active: true });
    expect(await admission(db.second, { ...target, projectId: q })).toBe("suspended");
    expect(await admission(db.second, { organizationId: unrelated })).toBe("allowed");
    const tick = new Date(Date.now() - 1000).toISOString();
    expect(await billing.call("iam.clearHold", input)).toMatchObject({
      active: false,
      generation: 2,
      source: "BILLING",
      effectiveSuspended: true,
    });
    expect(await admission(db.second, target)).toBe("suspended");
    expect(
      await operatorHold(iam, operator, { ...target, kind: "clearHold", reason: "done" }, "same"),
    ).toMatchObject({ effectiveSuspended: false, generation: 2, source: "OPERATOR" });
    expect(await admission(db.second, { ...target, projectId: q })).toBe("allowed");
    expect(await admission(db.second, { ...target, scheduledFor: tick })).toBe("suspended");
    expect(await admission(db.second, project)).toBe("suspended");
    await operatorHold(iam, operator, { ...project, kind: "clearHold", reason: "done" }, "same");
    expect(await admission(db.second, project)).toBe("allowed");
    expect(
      (await projectStates(db.db, { ...target, limit: 10 })).items.find(
        (r) => r.projectId === projectId,
      ),
    ).toMatchObject({ status: "INACTIVE", effectiveSuspended: false });
    expect(published.slice(begin).flatMap((f) => (f.event ? [f.event.payload] : []))).toEqual([
      expect.objectContaining({ source: "BILLING", active: true }),
      expect.objectContaining({ source: "OPERATOR", active: true }),
      expect.objectContaining({ source: "BILLING", active: false, effectiveSuspended: true }),
      expect.objectContaining({ source: "OPERATOR", active: false, effectiveSuspended: false }),
    ]);
    await expect(
      operatorHold(
        iam,
        { ...operator, roleEpoch: operator.roleEpoch + 1 },
        { ...target, kind: "setHold", reason: "support" },
        "same",
      ),
    ).rejects.toThrow();
    expect(await admission(db.second, target)).toBe("allowed");
  });

  it("SC-q4ct scopes the contact grant and rejects a stale or unverified owner", async () => {
    const { org: organizationId, owner, second } = await seed(db.db);
    const lookup = (ownerUserId: string, broker = billing) =>
      broker.call("iam.getOrganizationOwnerContact", { organizationId, ownerUserId });
    await expect(lookup(owner)).rejects.toThrow();
    contactGranted = true;
    try {
      await expect(lookup(owner, other)).rejects.toThrow();
      await expect(lookup(second)).rejects.toThrow();
      expect(await lookup(owner)).toEqual({ email: owner + "@example.test" });
      await db.db.transaction(async (tx) => {
        await tx.execute(
          sql`update iam.organization_member set is_owner=false where organization_id=${organizationId}`,
        );
        await tx.execute(sql`update iam.organization_member set is_owner=true
          where organization_id=${organizationId} and user_id=${second}`);
      });
      await expect(lookup(owner)).rejects.toThrow();
      expect(await lookup(second)).toEqual({ email: second + "@example.test" });
      await db.db.execute(sql`update iam.auth_user set email_verified=false where id=${second}`);
      await expect(lookup(second)).rejects.toThrow();
    } finally {
      contactGranted = false;
    }
  });

  it("SC-q4py closes owner recovery on role, hold, grant, handler or lifecycle changes", async () => {
    const { org: organizationId, owner, second } = await seed(db.db);
    const key = randomUUID();
    const tx = server.kernel.repository.txManager;
    let valid = true;
    const kernel = {
      repository: { txManager: tx },
      workflow: { instanceId: "test" },
      applicationTokenValidation: { verifyWorkflowGrant: async () => valid },
      getServices: () => ({ broker: iam }),
    } as unknown as typeof server.kernel;
    const recover = (user: string, input: Parameters<typeof recoverPayment>[3]) =>
      recoverPayment(kernel, key, accountExecution(user, randomUUID()).authorization, input);
    const amount = { operation: "balance", organizationId } as const;
    const commandKey = randomUUID();
    const pay = { operation: "payment", organizationId, commandKey } as const;
    const balance = { currency: "USD", amountMinor: 1200 };
    const session = { purpose: "payment", url: "https://provider.example.test/pay" };
    const target = { organizationId, commandKey: "billing", reason: "Invoice due" };
    await billing.call("iam.setHold", target);
    expect(enqueue.mock.calls.at(-1)?.[0]).toBe("iam.dispatchHoldGlobal");
    expect(await recover(owner, { operation: "list" })).toEqual({ organizations: [] });
    await expect(recover(owner, amount)).rejects.toThrow(RecoveryDenied);
    const requests: Parameters<typeof authorizeRecovery>[3][] = [];
    let closeDuringCall = false;
    const handler = (input: unknown) => {
      const request = input as Parameters<typeof authorizeRecovery>[3];
      requests.push(request);
      return request.operation === "balance" ? balance : session;
    };
    billing.register("billing.recoveryBalance", async (input) => {
      if (closeDuringCall) {
        await change({ kind: "setHold", organizationId, reason: "operator" });
      }
      return handler(input);
    });
    moduleInstalled = true;
    try {
      expect(await recover(owner, { operation: "list" })).toEqual({ organizations: [] });
      billing.register("billing.recoveryPayment", async (input) => handler(input));
      expect(await recover(owner, { operation: "list" })).toMatchObject({
        organizations: [{ name: organizationId }],
      });
      // Two providers for one recovery binding are ambiguous. The embedded module works alone.
      setServiceDeclarations([
        {
          service: "billing",
          roles: ["api"],
          groups: [],
          workflows: [],
          queues: [],
          contributions: {
            adminUi: [
              {
                module: "billing",
                extension: {
                  displayName: "Billing",
                  billingRecovery: { balance: "recoveryBalance", payment: "recoveryPayment" },
                },
              },
            ],
          },
        },
      ]);
      expect(await recover(owner, { operation: "list" })).toEqual({ organizations: [] });
      moduleInstalled = false;
      for (const input of [amount, pay]) {
        await expect(recover(second, input)).rejects.toThrow(RecoveryDenied);
      }
      expect(requests).toHaveLength(0);
      expect(await recover(owner, amount)).toEqual(balance);
      expect(await recover(owner, pay)).toEqual(session);
      const request = requests[1]!;
      const authorize = (caller = "billing", proof = request) =>
        authorizeRecovery(kernel, key, caller, proof);
      expect(await authorize()).toEqual({ organizationId, ownerUserId: owner, commandKey });
      expect(await authorize("other")).toBeNull();
      expect(await authorize("billing", { ...request, operation: "balance" })).toBeNull();
      expect(
        await authorize("billing", { ...request, proof: request.proof + ".invalid" }),
      ).toBeNull();
      expect(recoveryOperation.safeParse({ ...pay, purpose: "portal" }).success).toBe(false);
      expect(recoveryOperation.safeParse({ ...amount, operation: "manage" }).success).toBe(false);
      valid = false;
      expect(await authorize()).toBeNull();
      valid = true;
      await db.db.transaction(async (db) => {
        await db.execute(
          sql`update iam.organization_member set is_owner=false where organization_id=${organizationId}`,
        );
        await db.execute(sql`update iam.organization_member set is_owner=true
          where organization_id=${organizationId} and user_id=${second}`);
      });
      expect(await authorize()).toBeNull();
      await expect(recover(owner, pay)).rejects.toThrow(RecoveryDenied);
      closeDuringCall = true;
      await expect(recover(second, amount)).rejects.toThrow(RecoveryDenied);
      await expect(recover(second, pay)).rejects.toThrow(RecoveryDenied);
      await change({ kind: "clearHold", organizationId, reason: "done" });
      await change({ kind: "delete", organizationId, handle: organizationId });
      await expect(recover(second, pay)).rejects.toThrow(RecoveryDenied);
      expect(await recover(second, { operation: "list" })).toEqual({ organizations: [] });
    } finally {
      setServiceDeclarations([]);
      moduleInstalled = false;
    }
  });

  it("SC-nh41 preserves the active realm sender and admitted work during a project hold", async () => {
    const { org, p } = await seed(db.db);
    const project = server.kernel.repository.project;
    const input = { id: p, organizationId: org, activeOnly: true };
    await db.db.execute(sql`UPDATE iam.project SET status='active' WHERE id=${p}`);
    await change({ kind: "setHold", organizationId: org, projectId: p, reason: "project" });
    expect(await project.findIdentityById(input)).toBeNull();
    expect(await project.findIdentityById(input, "realmSender")).toMatchObject({ id: p });
    expect(await project.findIdentityById(input, "continuation")).toMatchObject({ id: p });
    await change({ kind: "setHold", organizationId: org, reason: "organization" });
    expect(await project.findIdentityById(input, "realmSender")).toBeNull();
    expect(await project.findIdentityById(input, "continuation")).toMatchObject({ id: p });
  });

  it("SC-dr11 SC-dr12 SC-od17 SC-tl15 SC-tlev cuts off immediately, restores the same request and fences a stale purge", async () => {
    const { org: organizationId, owner, p: projectId } = await seed(db.db);
    const target = { organizationId };
    const scan = async () =>
      (
        await billing.call<Awaited<ReturnType<typeof organizationStates>>>(
          "iam.listOrganizationStates",
          target,
        )
      ).items[0]!;
    expect(await change({ ...target, kind: "delete", handle: organizationId + " " })).toEqual({
      error: "INVALID_HANDLE",
    });
    const start = published.length;
    const remove = { ...target, kind: "delete" as const, handle: organizationId };
    const result = await change(remove, "first");
    expect(result.state).toBe("PENDING_DELETION");
    expect(await change(remove, "first")).toEqual(result);
    expect(
      await server.kernel.repository.project.entitlementTarget(organizationId, []),
    ).toMatchObject({ status: "active" });
    expect(await change(remove)).toEqual({ error: "ALREADY_PENDING" });
    expect(Date.parse(result.purgeDeadlineAt!) - Date.parse(result.cutoffAt!)).toBe(30 * 86400000);
    expect(await admission(db.second, { ...target, projectId })).toBe("suspended");
    expect(await scan()).toMatchObject({
      ownerUserId: owner,
      lifecycleGeneration: 1,
      deletionRequest: {
        withinRecovery: true,
        requestId: result.requestId,
        cutoffAt: result.cutoffAt,
        purgeDeadlineAt: result.purgeDeadlineAt,
      },
    });
    expect(published[start]).toMatchObject({
      application: { appliedAt: result.cutoffAt },
      event: {
        eventType: "organization.deletionRequested",
        payload: {
          organizationId,
          ownerUserId: owner,
          requestId: result.requestId,
          cutoffAt: result.cutoffAt,
          purgeDeadlineAt: result.purgeDeadlineAt,
          lifecycleGeneration: 1,
        },
      },
    });
    const stale = { ...target, requestId: result.requestId!, generation: 1 };
    expect(await step(stale, "claim")).toBeNull();
    await change({ ...target, kind: "setHold", reason: "retained" });
    await change({ ...target, kind: "restore", requestId: result.requestId! });
    const fact = published.at(-1)!;
    expect(fact.event).toMatchObject({
      eventType: "organization.restored",
      payload: {
        requestId: result.requestId,
        lifecycleGeneration: 2,
        restoredAt: fact.application.appliedAt,
      },
    });
    expect(await scan()).toMatchObject({
      lifecycle: "ACTIVE",
      effectiveState: "SUSPENDED",
      deletionRequest: null,
    });
    await change({ ...target, kind: "clearHold", reason: "done" });
    expect(await admission(db.second, { ...target, projectId })).toBe("allowed");
    const next = await change(remove);
    await expire(db.db, target);
    expect(next.lifecycleGeneration).toBe(3);
    expect(await step(stale, "claim")).toBeNull();
    expect((await scan()).deletionRequest).toMatchObject({
      requestId: next.requestId,
      withinRecovery: false,
    });
  });

  it("SC-dr15 waits for project provisioning without claiming a mutable set of Media owners", async () => {
    const { org: organizationId, p: projectId } = await seed(db.db);
    await db.db.execute(sql`UPDATE iam.project SET provisioning=true WHERE id=${projectId}`);
    const deletion = await change({ kind: "delete", organizationId, handle: organizationId });
    await expire(db.db, { organizationId });
    const job = {
      organizationId,
      requestId: deletion.requestId!,
      generation: deletion.lifecycleGeneration!,
    };
    expect(await step(job, "claim")).toMatchObject({ waiting: true });
    const repo = server.kernel.repository;
    await repo.txManager.run(() => repo.project.finishProvisioning(organizationId, projectId));
    expect(await admission(db.second, { organizationId, projectId })).toBe("suspended");
    expect((await step(job, "claim"))?.projects).toContain(projectId);
  });

  it("SC-w1g5 opens one recovery window for concurrent deletions of a project", async () => {
    const { org: organizationId, p: projectId } = await seed(db.db);
    const remove = { organizationId, projectId, kind: "delete" as const, handle: projectId };
    const window = async () =>
      (
        await db.pool.query(
          `SELECT lifecycle_state,lifecycle_generation,request_id,cutoff_at,purge_deadline_at
           FROM iam.project WHERE id=$1`,
          [projectId],
        )
      ).rows[0];
    const results = await Promise.all([
      change(remove, "race-a"),
      change(remove, "race-b"),
      change(remove, "race-a"),
      change(remove, "race-b"),
    ]);
    const winner = results[0]!.error ? "race-b" : "race-a";
    const [won, lost] = winner === "race-a" ? results : [results[1]!, results[0]!];
    expect(won).toMatchObject({ state: "PENDING_DELETION" });
    expect(lost).toEqual({ error: "ALREADY_PENDING" });
    expect(results[2]).toEqual(results[0]);
    expect(results[3]).toEqual(results[1]);
    const opened = await window();
    expect(opened).toMatchObject({
      lifecycle_state: "PENDING_DELETION",
      request_id: won!.requestId,
    });
    expect(await change(remove, winner)).toEqual(won);
    expect(await change(remove)).toEqual({ error: "ALREADY_PENDING" });
    expect(await window()).toEqual(opened);
    expect(
      await step({ organizationId, projectId, requestId: won!.requestId!, generation: 1 }, "claim"),
    ).toBeNull();
  });

  it("SC-dr13 SC-dr14 SC-dr16 SC-dr17 SC-pd47 SC-ad18 SC-f3v8 serializes the deadline and releases each slot only once", async () => {
    const { org: organizationId, p: projectId, q } = await seed(db.db);
    const project = { organizationId, projectId };
    const parent = { organizationId };
    const remove = { ...project, kind: "delete" as const, handle: projectId };
    const count = async () =>
      (
        await db.pool.query(
          "SELECT count(*)::int AS n FROM iam.project WHERE organization_id=$1 AND deleted_at IS NULL",
          [organizationId],
        )
      ).rows[0].n;
    const original = await change(remove);
    expect(await count()).toBe(2);
    expect(await admission(db.second, project)).toBe("suspended");
    expect(await admission(db.second, { ...parent, projectId: q })).toBe("allowed");
    await change({ ...project, kind: "restore", requestId: original.requestId! });
    expect(await admission(db.second, project)).toBe("allowed");
    const pending = await change(remove, "project-key");
    const child = {
      ...project,
      requestId: pending.requestId!,
      generation: pending.lifecycleGeneration!,
    };
    await expire(db.db, project);
    const tx = server.kernel.repository.txManager;
    const restore = contracts.lifecycleInput(
      "test",
      operator,
      { ...project, kind: "restore", requestId: child.requestId },
      "race",
    );
    const attempt = await contend(
      db.pool,
      tx,
      () => step(child, "claim"),
      () =>
        applyLifecycle(server.kernel, restore, {
          callerService: "iam",
          scope: { kind: "instance", instanceId: "test" },
          commandId: restore.scopedKey,
          requestHash: restore.digest,
        }),
      false,
    );
    expect(attempt.result.error).toBeDefined();
    expect(await count()).toBe(2);
    const edits = new OrganizationUpdateResultRepository(db.db, tx);
    const intent = {
      organizationId,
      actorId: operator.subject,
      commandId: randomUUID(),
      inputHash: "logo",
    };
    const file = randomUUID();
    const attachment = randomUUID();
    await tx.run(() => edits.reserveLogo(intent, file, attachment, ["fields", "roleCreate"]));
    const sibling = { ...parent, projectId: q, kind: "delete" as const, handle: q };
    const siblingPending = await change(sibling, "sibling");
    const hold = {
      organizationId,
      commandKey: "billing-purge",
      reason: "Awaiting settlement",
      externalRef: "old-obligation",
    };
    expect(await billing.call("iam.setHold", hold)).toMatchObject({
      source: "BILLING",
      active: true,
    });
    const orgInput = { ...parent, kind: "delete" as const, handle: organizationId };
    const deletion = await change(orgInput, "organization-key");
    await expire(db.db, parent);
    const job = {
      ...parent,
      requestId: deletion.requestId!,
      generation: deletion.lifecycleGeneration!,
    };
    expect(
      (await dueRequests(db.second)).filter((row) => row.organizationId === organizationId),
    ).toEqual([child]);
    expect(await step(job, "claim")).toMatchObject({ waiting: true });
    await expect(step(child, "release")).rejects.toThrow("Unconfirmed purge effect");
    expect(await count()).toBe(2);
    await acknowledge(child, "close:" + projectId, "unlink:" + projectId);
    expect(await step(child, "release")).toMatchObject({ projects: [projectId] });
    expect(await count()).toBe(1);
    expect(await step(job, "claim")).toMatchObject({ waiting: true });
    await expect(step(child, "finish")).rejects.toThrow("Unconfirmed purge effect");
    await acknowledge(child, "deleted:" + projectId);
    await step(child, "finish");
    expect(await step(child, "release")).toBeNull();
    expect(await step(job, "claim")).toEqual({ projects: [q] });
    await acknowledge(
      job,
      "close:" + q,
      "unlink:" + q,
      "logos",
      "closeOrganization",
      "unlinkOrganization",
    );
    expect(await step(job, "release")).toMatchObject({
      projects: [q],
      fact: {
        event: {
          eventType: "organization.purged",
          payload: { requestId: job.requestId, lifecycleGeneration: 2 },
        },
      },
    });
    // A parent-owned project has released capacity but is still waiting for
    // publication. Redispatch must pick up the parent, never a new child job.
    const repo = server.kernel.repository.project;
    expect(await repo.isPurged(organizationId, q)).toBe(false);
    expect(await repo.entitlementTarget(organizationId, [])).toMatchObject({ status: "purging" });
    expect(await change(sibling, "sibling")).toEqual(siblingPending);
    expect(
      (await dueRequests(db.second)).filter((r) => r.organizationId === organizationId),
    ).toEqual([job]);
    expect(await step(job, "claim")).toEqual({ projects: [q] });
    await expect(step(job, "finish")).rejects.toThrow("Unconfirmed purge effect");
    expect(await edits.hasPreparation(intent)).toBe(true);
    await acknowledge(job, "deleted:" + q, "purged");
    const editKey = randomUUID();
    await db.pool.query(
      `INSERT INTO iam.organization_update_result(organization_id,actor_id,command_id,input_hash,outcome)
         VALUES ($1,$2,$3,'digest',$4)`,
      [
        organizationId,
        operator.subject,
        editKey,
        organizationUpdateOutcome.parse({
          kind: "committed",
          eventId: randomUUID(),
          operations: [
            {
              type: "fields",
              applied: true,
              entity: { type: "Organization", id: organizationId },
              audit: {
                action: "UPDATE",
                affectedUserIds: ["former-owner@example.test"],
                changes: [{ path: "displayName", kind: "SET", after: { state: "OMITTED" } }],
              },
            },
          ],
        }),
      ],
    );
    await expect(step(job, "finish")).rejects.toThrow("Unsettled tenant command");
    const readEdit = async () =>
      (
        await db.pool.query(
          "SELECT input_hash,outcome FROM iam.organization_update_result WHERE organization_id=$1 AND command_id=$2",
          [organizationId, editKey],
        )
      ).rows[0];
    expect(JSON.stringify(await readEdit())).toContain("former-owner@example.test");
    expect(await change(orgInput, "organization-key")).toEqual(deletion);
    await db.pool.query(
      "UPDATE iam.organization_update_result SET event_accepted_at=now(),completed_at=now() WHERE organization_id=$1 AND command_id=$2",
      [organizationId, editKey],
    );
    const applicationCommand = { commandId: randomUUID(), requestHash: "application-digest" };
    const results = server.kernel.repository.commandResults;
    await server.kernel.repository.txManager.run(async () => {
      await results.once(
        applicationCommand,
        "applicationUpdate.target",
        async () => organizationId,
      );
      await results.once(applicationCommand, "applicationUpdate:0", async () => [
        {
          result: { type: "oauthClientUpdate", oauthClient: { name: "Former client" } },
          changes: { invalidations: ["changed"], statusChanges: [{ position: 1 }] },
        },
      ]);
    });
    await expect(step(job, "finish")).rejects.toThrow("Unsettled tenant command");
    await server.kernel.repository.txManager.run(async () => {
      await results.once(applicationCommand, "effect:invalidate", async () => true);
      await results.once(applicationCommand, "effect:status:1", async () => true);
    });
    // SC-ad18: the event of a deleted application user is not published yet.
    const userDeletion = { commandId: randomUUID(), requestHash: "user-deletion-digest" };
    await server.kernel.repository.txManager.run(() =>
      results.once(userDeletion, "applicationUserDelete", async () => ({
        organizationId,
        deletedAt: new Date().toISOString(),
      })),
    );
    await expect(step(job, "finish")).rejects.toThrow("Unsettled tenant command");
    await server.kernel.repository.txManager.run(() =>
      results.once(userDeletion, "effect:publish", async () => true),
    );
    await step(job, "finish");
    expect(await repo.isPurged(organizationId, q)).toBe(true);
    expect(await repo.entitlementTarget(organizationId, [])).toMatchObject({
      status: "closed",
      activated: true,
    });
    expect(await change(sibling, "sibling")).toEqual({ state: "PURGED" });
    expect(await edits.hasPreparation(intent)).toBe(false);
    const recovered = await edits.find(intent);
    expect(recovered).toMatchObject({
      status: "completed",
      outcome: {
        operations: [
          { type: "fields", errors: [{ code: "PURGED" }] },
          { type: "roleCreate", errors: [{ code: "PURGED" }] },
        ],
      },
    });
    expect(JSON.stringify(recovered)).not.toContain(file);
    expect(JSON.stringify(recovered)).not.toContain(attachment);
    expect(await edits.find({ ...intent, inputHash: "changed" })).toEqual({ status: "conflict" });
    expect(
      await tx.run(() => edits.reserveLogo(intent, file, attachment, ["fields", "roleCreate"])),
    ).toEqual(recovered);
    const compacted = await results.read(applicationCommand, "applicationUpdate:0");
    expect(JSON.stringify(compacted)).not.toContain("Former client");
    expect(compacted).toMatchObject({ value: [{ result: { errors: [{ code: "PURGED" }] } }] });
    const terminal = await readEdit();
    expect(organizationUpdateOutcome.parse(terminal.outcome)).toEqual(terminal.outcome);
    expect(terminal).toMatchObject({
      input_hash: "digest",
      outcome: {
        kind: "rejected",
        operations: [{ type: "fields", errors: [{ code: "PURGED" }] }],
      },
    });
    expect(JSON.stringify(terminal)).not.toContain("former-owner@example.test");
    expect(await count()).toBe(0);
    expect(await step(job, "claim")).toBeNull();
    const starts = enqueue.mock.calls.length;
    expect(await billing.call("iam.setHold", hold)).toEqual({ state: "PURGED" });
    expect(await billing.call("iam.setHold", { ...hold, externalRef: "changed" })).toEqual({
      error: "IDEMPOTENCY_CONFLICT",
    });
    expect(await change(remove, "project-key")).toEqual({ state: "PURGED" });
    expect(await change(orgInput, "organization-key")).toEqual({ state: "PURGED" });
    expect(await change({ ...orgInput, handle: "different" }, "organization-key")).toEqual({
      error: "IDEMPOTENCY_CONFLICT",
    });
    expect(enqueue.mock.calls).toHaveLength(starts);
    // A new command cannot bring the project back either.
    const late = await change({ ...project, kind: "restore", requestId: child.requestId });
    expect(late.error).toBeDefined();
    expect(await count()).toBe(0);
    const receipts = await db.pool.query(
      "SELECT c.outcome,r.result FROM iam.lifecycle_command c JOIN iam.command_result r USING(command_id) WHERE c.organization_id=$1 AND r.operation='lifecycle'",
      [organizationId],
    );
    expect(receipts.rows.length).toBeGreaterThan(0);
    for (const row of receipts.rows) {
      expect(row).toEqual({
        outcome: { state: "PURGED" },
        result: { value: { result: { state: "PURGED" } }, dates: [] },
      });
    }
    const current = await billing.call<Awaited<ReturnType<typeof organizationStates>>>(
      "iam.listOrganizationStates",
      parent,
    );
    expect(current.items[0]).toMatchObject({
      lifecycle: "PURGED",
      handle: organizationId,
      ownerUserId: null,
      deletionRequest: null,
      holds: [],
    });
  });

  it("SC-dr14 distinguishes a pending publication from a missing receipt", async () => {
    const { org } = await seed(db.db);
    const input = contracts.lifecycleInput(
      "test",
      operator,
      {
        kind: "delete",
        organizationId: org,
        handle: org,
      },
      randomUUID(),
    );
    const tx = server.kernel.repository.txManager;
    const commandId = randomUUID();
    const applied = await tx.run(() =>
      applyLifecycle(server.kernel, input, {
        callerService: "iam",
        scope: { kind: "instance", instanceId: "test" },
        commandId,
        requestHash: input.digest,
      }),
    );
    const { priorOutcome } = await import("../services/lifecycle/commands.js");
    await expect(priorOutcome(db.db, input)).rejects.toThrow("Lifecycle publication is pending");
    await tx.run(() => settleLifecycle(server.kernel, commandId));
    expect(await priorOutcome(db.db, input)).toEqual(applied.result);
  });

  it("SC-is12 changes cached Admin sign-in policy while preserving Ops recovery", async () => {
    await storage(db.pool).seedInstance();
    const settings = {
      ...initialInstancePolicy,
      name: "Team",
      defaultLocale: "de" as const,
      passwordSignIn: false,
      socialSignIn: false,
      sessionTtlSeconds: 172800,
      refreshTtlSeconds: 86400,
    };
    const next = { instance: "test", revision: 1, settings };
    const platform = { kind: "platform" } as const;
    const realms = server.kernel.authRealms;
    const manager = server.kernel.repository.txManager;
    const install = (policy: Parameters<typeof installSettings>[1], mail: boolean) =>
      manager.run(() => installSettings(manager.getConnection(), policy, mail));
    expect((await realms.resolve(platform)).policy.methods.password.signIn).toBe(true);
    await expect(install(next, false)).rejects.toThrow("SYSTEM_MAIL_UNAVAILABLE");
    expect((await currentSettings(db.second, "test")).revision).toBe(0);
    await install(next, true);
    expect(await currentSettings(db.second, "test")).toEqual(next);
    const policy = (await realms.resolve(platform)).policy;
    expect(policy.methods.password.signIn).toBe(false);
    expect(policy.methods.emailOtp.signIn).toBe(true);
    expect(
      (await realms.resolve({ ...platform, mode: "OPERATOR" })).policy.methods.password.signIn,
    ).toBe(true);
    const replica = new ApplicationAuthConfigurationRepository(
      db.second,
      iamTransactions(db.second),
      server.kernel.applicationAuthKeyring,
      server.kernel.applicationAuthLiveStateInvalidation,
    );
    expect(await replica.findActiveRealm(platform)).toMatchObject({
      socialSignIn: false,
      configuration: { sessionTtlSeconds: 172800, refreshTokenTtlSeconds: 86400 },
    });
    await install({ instance: "test", revision: 2, settings: { ...initialInstancePolicy } }, true);
    expect((await realms.resolve(platform)).policy.methods.password.signIn).toBe(true);
  });
});
