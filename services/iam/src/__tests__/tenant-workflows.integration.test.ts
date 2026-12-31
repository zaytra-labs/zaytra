import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { registerAuditContract } from "@zaytra/event-contracts";
import { registerGlobalIdTypes } from "@zaytra/graphql-global-id";
import { setServiceDeclarations } from "@zaytra/service-config";
import * as runtime from "@zaytra/service-runtime";
import { v7 } from "uuid";
import { iamGauges } from "../gauges.js";
import type { Kernel as IamKernel } from "../kernel/Kernel.js";
import type { AuthorizeParams } from "../scripts/organization/dto/AuthorizeDto.js";
import { Repository } from "../repositories/Repository.js";
import { runtimeDeclaration } from "../runtime-declaration.js";
import { dueRequests, purgeStep, type Job } from "../services/lifecycle/purge.js";
import { claimed } from "./support/deletion.js";
import { eventReply } from "./support/eventReply.js";
import { contend, seed, seedPlatformUsers, storage, type Fixture } from "./support/rbacStorage.js";
import { realmDatabase, type RealmDatabase } from "./support/realmDatabase.js";
import { statements } from "./support/statements.js";
import { accountExecution, tenantExecution } from "./support/workflowExecution.js";

for (const { eventType, ...policy } of runtimeDeclaration.contributions?.auditContracts ?? []) {
  registerAuditContract(eventType, { service: runtimeDeclaration.service, ...policy });
}

registerGlobalIdTypes(runtimeDeclaration.contributions?.globalIdTypes ?? {});

const ATTEMPTS = 6;
const retryable = (error: unknown) => runtime.isTransientOperationFailure(error);
async function attempt<T>(work: () => Promise<T>, attempts: number): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await work();
    } catch (error) {
      if (i >= attempts || !retryable(error)) {
        throw error;
      }
    }
  }
}
const passThrough = () => () => {};
type Transactions = { txManager(self: unknown): { run<T>(work: () => Promise<T>): Promise<T> } };

// Only the DBOS transport is replaced. A step is a direct call and a transactional step is one real
// IAM transaction, so nothing but the rows of PostgreSQL survives a stopped execution.
jest.unstable_mockModule("@zaytra/service-runtime", () => ({
  ...runtime,
  DBOS: { workflowID: undefined, sleep: async () => {} },
  retryDurableOperation: (work: () => Promise<unknown>) => attempt(work, ATTEMPTS),
  Workflow: passThrough,
  WorkflowStep: passThrough,
  ChildWorkflowStep: passThrough,
  SideEffectStep:
    (options?: { retry?: { maxAttempts?: number } }) =>
    (_target: object, _key: string, descriptor: PropertyDescriptor) => {
      const perform = descriptor.value;
      descriptor.value = function (...args: unknown[]) {
        return attempt(() => perform.apply(this, args), options?.retry?.maxAttempts ?? 1);
      };
    },
  createTransactionalStep:
    ({ txManager }: Transactions) =>
    (_target: object, _key: string, descriptor: PropertyDescriptor) => {
      const perform = descriptor.value;
      descriptor.value = function (...args: unknown[]) {
        return txManager(this).run(() => perform.apply(this, args));
      };
    },
}));
const { Kernel } = await import("../kernel/Kernel.js");
const { ProjectCreateWorkflow } =
  await import("../workflows/project-create/ProjectCreateWorkflow.js");
const { ProjectUpdateWorkflow } =
  await import("../workflows/project-update/ProjectUpdateWorkflow.js");
const { OrganizationCreateWorkflow } =
  await import("../workflows/organization-create/OrganizationCreateWorkflow.js");
const { OrganizationUpdateWorkflow } =
  await import("../workflows/organization-update/OrganizationUpdateWorkflow.js");
const { PurgeTenantWorkflow, PurgeStepWorkflow } =
  await import("../workflows/lifecycle/PurgeTenantWorkflow.js");
const { AuthorizeScript } = await import("../scripts/organization/AuthorizeScript.js");

const url = process.env.IAM_REALM_TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;
jest.setTimeout(30000);

type Call = { action: string; input: any };
type Event = { eventId: string; eventType: string; payload: any; audit?: any };

integration("Tenant workflows on PostgreSQL", () => {
  let db: RealmDatabase;
  let store: ReturnType<typeof storage>;
  let repository: Repository;
  let kernel: IamKernel;
  let f: Fixture;
  let workflows: {
    projectCreate: InstanceType<typeof ProjectCreateWorkflow>;
    projectUpdate: InstanceType<typeof ProjectUpdateWorkflow>;
    organizationCreate: InstanceType<typeof OrganizationCreateWorkflow>;
    organizationUpdate: InstanceType<typeof OrganizationUpdateWorkflow>;
    purgeTenant: InstanceType<typeof PurgeTenantWorkflow>;
    purgeStep: InstanceType<typeof PurgeStepWorkflow>;
  };

  // Media and Operations keep their own state. A test can replace one reply.
  const media = {
    calls: [] as Call[],
    groups: new Map<string, { ownerId: string; provisionId?: string }>(),
    links: new Map<string, string>(),
  };
  const assignments = new Map<string, unknown>();
  const events: Event[] = [];
  const intercept = jest.fn<(action: string, input: any) => Promise<unknown>>();
  const publish = jest.fn<(event: Event) => Promise<void>>();

  async function call(action: string, input: any) {
    media.calls.push({ action, input });
    const replaced = await intercept(action, input);
    if (replaced !== undefined) {
      return replaced;
    }
    const owner = input.ownerId ?? input.projectId;
    switch (action) {
      case "media.createAssetGroup":
      case "media.provisionProjectAssetGroup": {
        media.groups.set(owner, { ownerId: owner, provisionId: input.provisionId });
        const ownerType = action === "media.createAssetGroup" ? "organization" : "project";
        return { assetGroup: { ownerType, ownerId: owner }, userErrors: [] };
      }
      case "media.deleteAssetGroup":
      case "media.removeProjectAssetGroup":
        media.groups.delete(owner);
        return { userErrors: [] };
      case "media.logoAttachment": {
        const { operation, attachmentId, fileId } = input;
        if (operation === "prepare") {
          media.links.set(attachmentId, fileId);
          return { attachmentId, code: "LINKED" };
        }
        media.links.delete(attachmentId);
        return { attachmentId, code: "RELEASED" };
      }
      case "media.entityDeleted":
        return { unlinkedCount: 0 };
      case "media.closeLogoOwner":
        return { closed: true };
      default:
        throw new Error("Unexpected call " + action);
    }
  }
  const broker = {
    serviceName: "iam",
    call,
    getWorkflowRegistry: () => ({}),
    async runWorkflow(name: string, input: any, ...rest: unknown[]) {
      if (name === "iam.purgeStep") {
        const [identity] = rest as [{ content: unknown }];
        return workflows.purgeStep.run(input, {
          ...purgeContext,
          commandId: JSON.stringify(identity.content),
          requestHash: "purge-step",
        });
      }
      if (name === "operations.applyEntitlements") {
        const { kind, target, commandKey } = input.change;
        media.calls.push({ action: kind, input: input.change });
        const replaced = await intercept(kind, input.change);
        if (replaced !== undefined) {
          return replaced;
        }
        if (kind === "cancel") {
          assignments.delete(commandKey);
          return {};
        }
        if (!assignments.has(commandKey)) {
          assignments.set(commandKey, { iam: initialPolicy(target) });
        }
        return assignments.get(commandKey);
      }
      expect(name).toBe("events.emit");
      const reply = await eventReply(name, input, ...rest);
      const event = { ...reply, payload: input.payload, audit: input.audit };
      await publish(event);
      if (!events.some(({ eventId }) => eventId === event.eventId)) {
        events.push(event);
      }
      return reply;
    },
  };
  const purgeContext = {
    callerService: "iam",
    scope: { kind: "instance" as const, instanceId: "test" },
  };
  function initialPolicy(target: string) {
    return {
      scope: "organization",
      target,
      service: "iam",
      revision: 1,
      limits: Object.fromEntries(
        iamGauges.filter((g) => g.scope === "organization").map((g) => [g.key, g.default]),
      ),
    };
  }

  beforeAll(async () => {
    setServiceDeclarations([]);
    db = await realmDatabase(url!);
    await db.pool.query("INSERT INTO iam.auth_realm(kind,enabled) VALUES('platform',true)");
    store = storage(db.pool);
    repository = await Repository.create({
      db: store.db,
      applicationAuthKeyring: { activeVersion: 1 },
    } as unknown as Parameters<typeof Repository.create>[0]);
    const logger = { debug() {}, error() {}, info() {}, warn() {} };
    const applicationTokenValidation = { verifyWorkflowGrant: async () => true };
    const services = { repository, logger, applicationTokenValidation, broker };
    kernel = Object.assign(Object.create(Kernel.prototype), {
      repository,
      services,
      workflow: { instanceId: "test" },
      applicationTokenValidation,
      observeScript: (_script: unknown, _context: unknown, work: () => Promise<unknown>) => work(),
    });
    const host = [broker as never, kernel] as const;
    workflows = {
      projectCreate: new ProjectCreateWorkflow(...host),
      projectUpdate: new ProjectUpdateWorkflow(...host),
      organizationCreate: new OrganizationCreateWorkflow(...host),
      organizationUpdate: new OrganizationUpdateWorkflow(...host),
      purgeTenant: new PurgeTenantWorkflow(...host),
      purgeStep: new PurgeStepWorkflow(...host),
    };
  });
  beforeEach(async () => {
    intercept.mockReset();
    publish.mockReset();
    media.calls.length = 0;
    media.groups.clear();
    media.links.clear();
    assignments.clear();
    events.length = 0;
    await store.seedInstance();
    f = await seed(store.db);
  });
  afterAll(async () => {
    await db?.close();
  });

  const actions = () => media.calls.map(({ action }) => action);
  const rows = async (text: string, values: unknown[] = []) =>
    (await db.pool.query(text, values)).rows;
  const context = (userId: string) => ({
    userId,
    requestId: v7(),
    requestTimestamp: 1,
    locale: "en",
  });
  async function allowed(
    subject: string,
    domain: string,
    resource: string,
    action: string,
    organizationId = f.org,
  ) {
    const result = await new AuthorizeScript({ repository } as never).run({
      subject,
      organizationId,
      domain,
      resource,
      action,
    } as AuthorizeParams);
    return result.allowed;
  }

  describe("projects", () => {
    const slug = () => "shop-" + v7();
    function create(
      userId: string,
      identity: { name: string; displayName: string; status?: "active" | "inactive" },
      commandId = v7() as string,
      organizationId = f.org,
    ) {
      return workflows.projectCreate.run(
        { ...context(userId), organizationId, identity } as never,
        {
          ...tenantExecution(userId, organizationId),
          commandId,
          requestHash: JSON.stringify(identity),
        },
      );
    }
    function update(
      userId: string,
      identity: { name: string; displayName: string },
      commandId = v7() as string,
      projectId = f.p,
    ) {
      return workflows.projectUpdate.run(
        { ...context(userId), organizationId: f.org, projectId, identity } as never,
        {
          ...tenantExecution(userId, f.org, projectId),
          commandId,
          requestHash: JSON.stringify(identity),
        },
      );
    }
    const project = async (id: string) =>
      (await rows("SELECT * FROM iam.project WHERE id=$1", [id]))[0];
    const roles = (id: string) =>
      rows(
        `SELECT u.id, u.user_id, r.name FROM iam.user_role u JOIN iam.role r ON r.id=u.role_id
         WHERE u.domain=$1 ORDER BY u.id`,
        ["project:" + id],
      );

    it("SC-a4k7 SC-f1q8 refuses a creator without a permission or membership", async () => {
      const removed = f.actor;
      await rows("DELETE FROM iam.organization_member WHERE organization_id=$1 AND user_id=$2", [
        f.org,
        removed,
      ]);
      await store.observeChanges("unchanged", async () => {
        for (const userId of [f.target, f.foreignOwner, removed]) {
          expect(await create(userId, { name: slug(), displayName: "Shop" })).toMatchObject({
            projectId: null,
            applied: false,
            userErrors: [{ code: "FORBIDDEN" }],
          });
        }
      });
      expect(actions()).toEqual([]);
      expect(events).toEqual([]);
    });

    it("SC-d9p4 SC-z6r8 records the defaults and keeps the name reserved", async () => {
      const name = slug();
      const { projectId, applied } = await create(f.owner, { name, displayName: "Shop" });
      expect(applied).toBe(true);
      const row = await project(projectId!);
      expect(row).toMatchObject({
        organization_id: f.org,
        name,
        status: "active",
        deleted_at: null,
        provisioning: false,
      });
      expect(row.created_at).toMatch(/T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
      expect(row.updated_at).toMatch(/T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
      expect(await create(f.second, { name, displayName: "Other" })).toMatchObject({
        projectId: null,
        userErrors: [{ code: "DUPLICATE_VALUE", field: ["input", "name"] }],
      });
      expect(await project(projectId!)).toEqual(row);
      expect(await rows("SELECT id FROM iam.project WHERE name=$1", [name])).toHaveLength(1);
    });

    it("SC-r7c3 does not take over the name of an inactive project", async () => {
      await rows("UPDATE iam.project SET status='inactive' WHERE id=$1", [f.p]);
      await store.observeChanges("unchanged", async () => {
        expect(await create(f.owner, { name: f.p, displayName: "Shop" })).toMatchObject({
          projectId: null,
          userErrors: [{ code: "DUPLICATE_VALUE" }],
        });
      });
      expect(actions()).toEqual([]);
    });

    it("SC-j6w2 SC-u7k1 keeps one complete project while its publication fails and recovers", async () => {
      const identity = { name: slug(), displayName: "Shop" };
      const commandId = v7();
      publish.mockRejectedValue(new Error("Events unavailable"));
      await expect(create(f.owner, identity, commandId)).rejects.toThrow("Events unavailable");
      await expect(create(f.owner, identity, commandId)).rejects.toThrow("Events unavailable");
      expect(events).toEqual([]);
      const [created, ...others] = await rows("SELECT * FROM iam.project WHERE name=$1", [
        identity.name,
      ]);
      expect(others).toEqual([]);
      expect(created).toMatchObject({ provisioning: false, deleted_at: null });
      const access = await roles(created.id);
      expect(access).toMatchObject([{ user_id: f.owner, name: "admin" }]);
      expect(await allowed(f.owner, "project:" + created.id, "project.data", "write")).toBe(true);

      publish.mockReset();
      expect(await create(f.owner, identity, commandId)).toMatchObject({ projectId: created.id });
      await create(f.owner, identity, commandId);
      expect(events).toMatchObject([
        { eventType: "projectCreated", payload: { projectId: created.id } },
      ]);
      expect(publish).toHaveBeenCalledTimes(1);
      expect(await project(created.id)).toEqual(created);
      expect(await roles(created.id)).toEqual(access);
      expect(actions()).toEqual(["media.provisionProjectAssetGroup"]);
    });

    it("SC-f6v2 SC-y4r7 publishes one event with every changed name and accepts the current slug", async () => {
      expect(await update(f.actor, { name: f.p, displayName: "New name" })).toMatchObject({
        applied: true,
        userErrors: [],
      });
      expect(await project(f.p)).toMatchObject({ name: f.p, display_name: "New name" });
      events.length = 0;
      const name = slug();
      expect(await update(f.actor, { name, displayName: "Second name" })).toMatchObject({
        applied: true,
      });
      expect(await project(f.p)).toMatchObject({ name, display_name: "Second name" });
      expect(events).toHaveLength(1);
      expect(events[0]!.eventType).toBe("projectUpdated");
      const [operation] = events[0]!.audit.operations;
      expect(operation.changes.map(({ path }: { path: string }) => path)).toEqual([
        "name",
        "displayName",
      ]);
    });

    it("SC-m7h2 a reader cannot edit an accessible project", async () => {
      await rows("UPDATE iam.user_role SET role_id=$2 WHERE id=$1", [f.assignmentId, f.viewer]);
      expect(await allowed(f.target, f.projectP, "project.profile", "read")).toBe(true);
      await store.observeChanges("unchanged", async () => {
        expect(await update(f.target, { name: slug(), displayName: "Changed" })).toMatchObject({
          projectId: null,
          applied: false,
          userErrors: [{ code: "FORBIDDEN" }],
        });
      });
      expect(events).toEqual([]);
    });

    it("SC-b6w2 an update that waits for a deletion does not restore the project", async () => {
      const updated = await contend(
        db.pool,
        repository.txManager as never,
        async () => {
          await claimed(repository.txManager.getConnection(), {
            organizationId: f.org,
            projectId: f.p,
          });
          expect(
            await repository.project.close(f.org, fromEpochMilliseconds(Date.now()), f.p),
          ).toEqual([f.p]);
        },
        () => update(f.second, { name: slug(), displayName: "Changed" }),
        false,
      );
      expect(updated).toMatchObject({
        projectId: null,
        applied: false,
        userErrors: [expect.anything()],
      });
      const row = await project(f.p);
      expect(row.deleted_at).not.toBeNull();
      expect(row.name).toBe(f.p);
      expect(events).toEqual([]);
    });

    it("SC-pc13 settles an admitted reservation after its creator and parent are cut off", async () => {
      const purgeId = v7();
      let job: Job;
      const cutOff = async () => {
        await rows("DELETE FROM iam.organization_member WHERE organization_id=$1 AND user_id=$2", [
          f.org,
          f.actor,
        ]);
        await rows(
          `UPDATE iam.organization SET lifecycle_state='PENDING_DELETION',request_id=$2,
           cutoff_at=now()-interval '720 hours',purge_deadline_at=now() WHERE id=$1`,
          [f.org, randomUUID()],
        );
        job = (await dueRequests(store.db)).find((due) => due.organizationId === f.org)!;
        // The purge waits for the reservation instead of closing the group set without it.
        expect(
          await repository.txManager.run(() => purgeStep(kernel, { job, phase: "claim", purgeId })),
        ).toEqual({ projects: [], waiting: true });
      };
      // A failed preparation releases the reservation and the group exactly once.
      const failed = { name: slug(), displayName: "Failed" };
      const commandId = v7();
      intercept.mockImplementation(async (action) => {
        if (action === "media.provisionProjectAssetGroup") {
          return { assetGroup: null, userErrors: [{ code: "REJECTED", message: "rejected" }] };
        }
        return undefined;
      });
      await expect(create(f.anotherActor, failed, commandId)).rejects.toThrow("rejected");
      await expect(create(f.anotherActor, failed, commandId)).rejects.toThrow("cancelled");
      expect(actions().filter((a) => a === "media.removeProjectAssetGroup")).toHaveLength(1);
      expect(media.groups.size).toBe(0);
      const [released] = await rows("SELECT * FROM iam.project WHERE name=$1", [failed.name]);
      expect(released.deleted_at).not.toBeNull();
      expect(await roles(released.id)).toEqual([]);

      intercept.mockReset();
      intercept.mockImplementationOnce(async () => {
        await cutOff();
        return undefined;
      });
      const identity = { name: slug(), displayName: "Admitted" };
      const { projectId } = await create(f.actor, identity);
      expect(await project(projectId!)).toMatchObject({ provisioning: false, deleted_at: null });
      expect(await roles(projectId!)).toEqual([]);
      expect(media.groups.has(projectId!)).toBe(true);
      await workflows.purgeTenant.run(
        { job: job! },
        { ...purgeContext, commandId: purgeId, requestHash: "purge" },
      );
      expect(media.groups.has(projectId!)).toBe(false);
      expect(await project(projectId!)).toMatchObject({ lifecycle_state: "PURGED" });
    });
  });

  describe("organization creation", () => {
    let creator: string;
    beforeEach(() => {
      creator = f.foreignOwner;
    });
    const input = () => ({ name: "store-" + v7(), displayName: "Store" });
    function create(
      identity: { name: string; displayName: string },
      commandId = v7() as string,
      userId = creator,
    ) {
      const { userId: _userId, ...rest } = context(userId);
      return workflows.organizationCreate.run(
        { ...identity, context: rest } as never,
        accountExecution(userId, commandId),
      );
    }
    const organizations = (name: string) =>
      rows("SELECT * FROM iam.organization WHERE name=$1", [name]);

    it("SC-oc17 a failure of the initial access leaves nothing behind", async () => {
      const identity = input();
      const before = await store.snapshot();
      const { error } = await statements(() => create(identity), /insert into "iam"\."user_role"/i);
      expect(error).toBeDefined();
      expect(await store.snapshot()).toEqual(before);
      expect(await organizations(identity.name)).toEqual([]);
      expect(actions()).toEqual([]);
      expect(events).toEqual([]);
    });

    it("SC-oc18 SC-oc23 returns two organizations of one user only with their own asset groups", async () => {
      const first = input();
      const one = await create(first);
      const [stored] = await organizations(first.name);
      expect(one).toMatchObject({ organization: { id: stored.id }, userErrors: [] });
      expect(stored).toMatchObject({ provisioning: false, lifecycle_state: "ACTIVE" });
      expect(media.groups.get(stored.id)).toMatchObject({ ownerId: stored.id });
      const second = input();
      const two = await create(second);
      expect(two.organization!.id).not.toBe(stored.id);
      expect(media.groups.get(two.organization!.id)).toBeDefined();
      expect(await organizations(first.name)).toEqual([stored]);
    });

    it("SC-oc19 SC-oc21 a refused or foreign asset group leaves no available organization", async () => {
      const foreign = randomUUID();
      for (const reply of [
        { assetGroup: null, userErrors: [{ code: "REJECTED", message: "Media rejected" }] },
        { assetGroup: { ownerType: "organization", ownerId: foreign }, userErrors: [] },
      ]) {
        media.calls.length = 0;
        media.groups.set(foreign, { ownerId: foreign });
        const identity = input();
        const commandId = v7();
        let applicationId = "";
        intercept.mockImplementation(async (action, { ownerId }) => {
          if (action !== "media.createAssetGroup") {
            return undefined;
          }
          // An application can only be provisioned in a ready organization.
          const state =
            "UPDATE iam.organization SET provisioning=$2,lifecycle_state=$3 WHERE id=$1";
          await rows(state, [ownerId, false, "ACTIVE"]);
          const { application } =
            await repository.applicationAuthConfiguration.provisionApplication({
              organizationId: ownerId,
              name: "store",
              displayName: "Store",
            });
          applicationId = application.id;
          await rows(state, [ownerId, true, "PROVISIONING"]);
          return reply;
        });
        const message = reply.userErrors[0]?.message ?? "Media asset group failed";
        await expect(create(identity, commandId)).rejects.toThrow(message);
        const [closed] = await organizations(identity.name);
        expect(closed).toMatchObject({ lifecycle_state: "CANCELLED" });
        expect(closed.deleted_at).not.toBeNull();
        expect(await repository.organization.findById(closed.id)).toBeNull();
        const [application] = await rows("SELECT * FROM iam.application WHERE id=$1", [
          applicationId,
        ]);
        expect(application.deleted_at).not.toBeNull();
        const removed = media.calls.filter(({ action }) => action === "media.deleteAssetGroup");
        expect(removed.map((item) => item.input)).toEqual([
          { ownerType: "organization", ownerId: closed.id, provisionId: commandId },
        ]);
        expect(media.groups.get(foreign)).toEqual({ ownerId: foreign });
        expect(events).toEqual([]);
      }
    });

    it("SC-oc20 repeats a transient Media failure for the same organization", async () => {
      const identity = input();
      const failure = { assetGroup: null, userErrors: [{ code: "INTERNAL_ERROR", message: "x" }] };
      let failures = 2;
      intercept.mockImplementation(async (action) =>
        action === "media.createAssetGroup" && failures-- > 0 ? failure : undefined,
      );
      const { organization, userErrors } = await create(identity);
      expect(userErrors).toEqual([]);
      const requests = media.calls.filter(({ action }) => action === "media.createAssetGroup");
      expect(requests).toHaveLength(3);
      expect(new Set(requests.map(({ input: { ownerId } }) => ownerId))).toEqual(
        new Set([organization!.id]),
      );
      expect(await organizations(identity.name)).toHaveLength(1);
    });

    it("SC-oc28 recovers a committed assignment whose reply and receipt were lost", async () => {
      const identity = input();
      const commandId = v7();
      intercept.mockImplementationOnce(async (_kind, change) => {
        assignments.set(change.commandKey, { iam: initialPolicy(change.target) });
        throw new Error("reply lost");
      });
      await expect(create(identity, commandId)).rejects.toThrow("reply lost");
      const [reserved] = await organizations(identity.name);
      expect(reserved).toMatchObject({ provisioning: true, deleted_at: null });
      expect(await repository.organization.findById(reserved.id)).toBeNull();
      const saved = assignments.get(commandId);

      const once = repository.commandResults.once.bind(repository.commandResults);
      const receipt = jest.spyOn(repository.commandResults, "once").mockImplementation(((
        ...args: Parameters<typeof once>
      ) => {
        if (args[1] === "organizationCreate.policy") {
          throw new Error("receipt lost");
        }
        return once(...args);
      }) as never);
      await expect(create(identity, commandId)).rejects.toThrow("receipt lost");
      receipt.mockRestore();
      expect(actions()).not.toContain("media.createAssetGroup");
      expect(await repository.organization.findById(reserved.id)).toBeNull();

      const { organization } = await create(identity, commandId);
      expect(organization!.id).toBe(reserved.id);
      expect(assignments.get(commandId)).toBe(saved);
      expect(assignments.size).toBe(1);
      expect(actions().at(-1)).toBe("media.createAssetGroup");
      expect(await organizations(identity.name)).toHaveLength(1);
    });

    it("SC-oc30 waits for the instance policy and then uses the current settings", async () => {
      const [policy] = await rows(
        "SELECT snapshot FROM iam.policy_snapshots WHERE scope='instance'",
      );
      await rows("DELETE FROM iam.policy_snapshots WHERE scope='instance'");
      try {
        const identity = input();
        const commandId = v7();
        const before = await store.snapshot();
        intercept.mockImplementation(async (action) => {
          if (action === "operations.instancePolicy") {
            throw new Error("Operations unavailable");
          }
          return undefined;
        });
        await expect(create(identity, commandId)).rejects.toMatchObject({ retryable: true });
        expect(await store.snapshot()).toEqual(before);
        // The recovered policy leaves no owner slot, so the same command reserves nothing.
        const { snapshot } = policy;
        const full = structuredClone(snapshot);
        for (const [key, limit] of Object.entries<{ mode: string; value: number | null }>(
          full.limits,
        )) {
          if (key.startsWith("iam.")) {
            Object.assign(limit, { mode: "HARD", value: 0 });
          }
        }
        intercept.mockImplementation(async (action) =>
          action === "operations.instancePolicy" ? full : undefined,
        );
        expect(await create(identity, commandId)).toMatchObject({
          organization: null,
          userErrors: [{ code: "LIMIT_EXCEEDED" }],
        });
        expect(await organizations(identity.name)).toEqual([]);
        await rows("DELETE FROM iam.policy_snapshots WHERE scope='instance'");
        intercept.mockImplementation(async (action) =>
          action === "operations.instancePolicy" ? snapshot : undefined,
        );
        const { organization } = await create(identity);
        expect(await organizations(identity.name)).toMatchObject([{ id: organization!.id }]);
      } finally {
        await rows("DELETE FROM iam.policy_snapshots WHERE scope='instance'");
      }
    });
  });

  describe("organization updates", () => {
    const org = () => ({ organizationId: f.org });
    const fields = (values: object) => ({ type: "fields", command: { ...org(), ...values } });
    const member = (type: string, userId: string, domain?: string, role?: string) => ({
      type,
      command: { ...org(), userId, ...(domain ? { domain } : {}), ...(role ? { role } : {}) },
    });
    const invite = (userId: string, ...roles: { domain: string; role: string }[]) => ({
      type: "memberInvite",
      command: { ...org(), invitedBy: f.second, email: userId + "@example.test", roles },
    });
    const createRole = (name: string, domain: string, ...resources: string[]) => ({
      type: "roleCreate",
      command: {
        ...org(),
        name,
        domain,
        displayName: name,
        permissions: resources.map((resource) => ({ resource, action: "read" })),
      },
    });
    const updateRole = (roleId: string, operations: object) => ({
      type: "roleUpdate",
      command: { ...org(), roleId, operations },
    });
    function update(
      userId: string,
      operations: { type: string; command: any }[],
      commandId = v7() as string,
      { hash, sessionId }: { hash?: string; sessionId?: string } = {},
    ) {
      const execution = tenantExecution(userId, f.org);
      return workflows.organizationUpdate.run(
        {
          organizationId: f.org,
          operations: operations.map((op, i) => ({ ...op, fieldPath: ["operations", String(i)] })),
          context: { ...context(userId), organizationId: f.org },
        } as never,
        {
          ...execution,
          authorization: {
            ...execution.authorization,
            ...(sessionId ? { sessionId } : {}),
          } as never,
          commandId,
          requestHash: hash ?? JSON.stringify(operations),
        },
      );
    }
    const organization = async () =>
      (await rows("SELECT * FROM iam.organization WHERE id=$1", [f.org]))[0];
    const assignments = (userId: string) =>
      rows(
        `SELECT u.id, u.domain, r.name, u.granted_by, u.granted_at FROM iam.user_role u
         JOIN iam.role r ON r.id=u.role_id
         WHERE u.organization_id=$1 AND u.user_id=$2 ORDER BY u.id`,
        [f.org, userId],
      );
    const membership = (userId: string) =>
      rows("SELECT * FROM iam.organization_member WHERE organization_id=$1 AND user_id=$2", [
        f.org,
        userId,
      ]);
    const role = async (id: string) => (await rows("SELECT * FROM iam.role WHERE id=$1", [id]))[0];
    const permissions = (roleId: string) =>
      rows("SELECT * FROM iam.role_permission WHERE role_id=$1 ORDER BY resource, action", [
        roleId,
      ]);
    const updates = () => events.filter(({ eventType }) => eventType === "organizationUpdated");
    const logoCalls = (operation: string) =>
      media.calls.filter(
        ({ action, input }) => action === "media.logoAttachment" && input.operation === operation,
      );
    /** Run once, right after Media confirmed the new link. */
    function afterPreparation(work: () => Promise<unknown>) {
      intercept.mockImplementation(async (action, input) => {
        if (action !== "media.logoAttachment" || input.operation !== "prepare") {
          return undefined;
        }
        intercept.mockReset();
        media.links.set(input.attachmentId, input.fileId);
        await work();
        return { attachmentId: input.attachmentId, code: "LINKED" };
      });
    }
    async function withLogo() {
      const logoId = randomUUID();
      expect(await update(f.second, [fields({ logoId })])).toMatchObject({ userErrors: [] });
      media.calls.length = 0;
      events.length = 0;
      return logoId;
    }
    // The last statement of the group, sent after every write of the command.
    const RESULT = /insert into "iam"\."organization_update_result"/i;

    it("SC-ou11 applies the profile of an administrator with an opaque account ID", async () => {
      const opaque = "legacy-user-" + v7();
      await seedPlatformUsers(store.db, [opaque]);
      await rows(
        "INSERT INTO iam.organization_member(id,organization_id,user_id) VALUES ($1,$2,$3)",
        [v7(), f.org, opaque],
      );
      await rows(
        `INSERT INTO iam.user_role(id,organization_id,domain,role_id,user_id)
         SELECT uuidv7(),organization_id,'org',id,$2 FROM iam.role
         WHERE organization_id=$1 AND domain='org' AND name='delegate'`,
        [f.org, opaque],
      );
      for (const [userId, displayName] of [
        [f.actor, "First"],
        [opaque, "Second"],
      ] as const) {
        expect(await update(userId, [fields({ displayName })])).toMatchObject({
          organization: { id: f.org },
          operationResults: [{ applied: true }],
        });
        expect(await organization()).toMatchObject({ display_name: displayName });
      }
      const invalid = await update(opaque, [
        { type: "fields", command: { organizationId: "legacy", displayName: "Third" } },
      ]);
      expect(invalid).toMatchObject({ organization: null, userErrors: [expect.anything()] });
      expect(await organization()).toMatchObject({ display_name: "Second" });
    });

    it("SC-ou20 SC-ou21 commits the name, display name and logo together or not at all", async () => {
      const before = await organization();
      const values = { name: "org-" + v7(), displayName: "Renamed", logoId: randomUUID() };
      const commandId = v7();
      const { error, result } = await statements(
        () => update(f.second, [fields(values)], commandId),
        RESULT,
      );
      expect(error).toBeDefined();
      expect(result).toBeUndefined();
      expect(await organization()).toEqual(before);
      expect(events).toEqual([]);

      let visible: unknown;
      publish.mockImplementationOnce(async () => {
        visible = await organization();
      });
      expect(await update(f.second, [fields(values)], commandId)).toMatchObject({
        organization: { id: f.org },
        userErrors: [],
      });
      const committed = {
        name: values.name,
        display_name: values.displayName,
        logo_id: values.logoId,
      };
      expect(visible).toMatchObject(committed);
      expect(await organization()).toMatchObject(committed);
    });

    it("SC-ou22 removes only the new link when the name is taken after linking", async () => {
      const logoId = await withLogo();
      const before = await organization();
      const name = "taken-" + v7();
      afterPreparation(() =>
        rows("UPDATE iam.organization SET name=$2 WHERE id=$1", [f.other, name]),
      );
      const next = randomUUID();
      expect(await update(f.second, [fields({ name, logoId: next })])).toMatchObject({
        organization: null,
        userErrors: [{ code: "CONFLICT", field: ["operations", "0", "name"] }],
      });
      expect(await organization()).toEqual(before);
      expect([...media.links]).toEqual([[before.logo_attachment_id, logoId]]);
      expect(logoCalls("release").map(({ input }) => input.fileId)).toEqual([next]);
      expect(events).toEqual([]);
    });

    it("SC-ou23 keeps the committed logo and finishes only after the old link is removed", async () => {
      const previous = await withLogo();
      const logoId = randomUUID();
      const commandId = v7();
      intercept.mockImplementation(async (_action, { operation }) => {
        if (operation === "release") {
          throw new runtime.RetryableError("Media unavailable");
        }
        return undefined;
      });
      await expect(update(f.second, [fields({ logoId })], commandId)).rejects.toThrow(
        "Media unavailable",
      );
      expect(logoCalls("release").length).toBeGreaterThan(1);
      const committed = await organization();
      expect(committed.logo_id).toBe(logoId);
      expect([...media.links.values()].sort()).toEqual([previous, logoId].sort());
      expect(events).toEqual([]);

      intercept.mockReset();
      expect(await update(f.second, [fields({ logoId })], commandId)).toMatchObject({
        organization: { id: f.org },
        userErrors: [],
      });
      expect([...media.links.values()]).toEqual([logoId]);
      expect(await organization()).toEqual(committed);
      expect(logoCalls("prepare")).toHaveLength(1);
      expect(updates()).toHaveLength(1);
    });

    it("SC-ou26 a conflict of a late position rolls the whole group back", async () => {
      const logoId = await withLogo();
      const before = await store.snapshot();
      const operations = [
        fields({ displayName: "Changed", logoId: randomUUID() }),
        member("memberRoleChange", f.target, f.projectP, "viewer"),
        member("memberRoleChange", f.actor, f.projectP, "viewer"),
      ];
      const commandId = v7();
      const refused = {
        organization: null,
        operationResults: [{ applied: false }, { applied: false }, { applied: false }],
        userErrors: [{ code: "CONFLICT", field: ["operations", "2", "role"] }],
      };
      const { result } = await statements(
        () => update(f.second, operations, commandId),
        /update "iam"\."user_role"/i,
        { skip: 1, details: { code: "23505", constraint: "idx_user_role_unique" } },
      );
      expect(result).toMatchObject(refused);
      expect(await update(f.second, operations, commandId)).toEqual(result);
      expect(await store.snapshot()).toEqual(before);
      expect([...media.links.values()]).toEqual([logoId]);
      expect(events).toEqual([]);
    });

    it("SC-ou27 a forbidden member position is refused before Media is called", async () => {
      await rows(
        `UPDATE iam.role_permission SET action='write' WHERE resource='org.members'
         AND organization_id=$1`,
        [f.org],
      );
      await store.observeChanges("unchanged", async () => {
        expect(
          await update(f.actor, [
            fields({ logoId: randomUUID() }),
            member("memberRemove", f.target),
          ]),
        ).toMatchObject({
          organization: null,
          userErrors: [{ code: "FORBIDDEN", field: expect.arrayContaining(["operations", "1"]) }],
        });
      });
      expect(media.calls).toEqual([]);
      expect(events).toEqual([]);
    });

    it("SC-ou38 repeats an accepted publication with the same event and saved facts", async () => {
      const logoId = randomUUID();
      const operations = [
        fields({ displayName: "Changed", logoId }),
        member("memberAccessGrant", f.second, f.projectP, "viewer"),
      ];
      const commandId = v7();
      const { error } = await statements(
        () => update(f.owner, operations, commandId),
        /update "iam"\."organization_update_result"/i,
      );
      expect(error).toBeDefined();
      expect(updates()).toHaveLength(1);
      const committed = await store.snapshot();
      const result = await update(f.owner, operations, commandId);
      expect(result).toMatchObject({ organization: { id: f.org }, userErrors: [] });
      expect(await update(f.owner, operations, commandId)).toEqual(result);
      const published = publish.mock.calls.map(([event]) => event);
      expect(published.length).toBeGreaterThan(1);
      for (const event of published) {
        expect(event).toEqual(published[0]);
      }
      expect(updates()).toHaveLength(1);
      expect(await store.snapshot()).toEqual(committed);
      expect(logoCalls("prepare")).toHaveLength(1);
      expect([...media.links.values()]).toEqual([logoId]);
    });

    it("SC-ou39 finishes the cleanup of a rejected command after permissions changed", async () => {
      const logoId = await withLogo();
      const operations = [
        fields({ logoId: randomUUID() }),
        member("memberRoleChange", f.target, f.projectP, "viewer"),
      ];
      const commandId = v7();
      afterPreparation(async () => {
        await rows("DELETE FROM iam.user_role WHERE id=$1", [f.assignmentId]);
        intercept.mockImplementation(async (_action, { operation }) => {
          if (operation === "release") {
            throw new runtime.RetryableError("Media unavailable");
          }
          return undefined;
        });
      });
      await expect(update(f.actor, operations, commandId)).rejects.toThrow("Media unavailable");
      expect(media.links.size).toBe(2);
      await rows("DELETE FROM iam.organization_member WHERE organization_id=$1 AND user_id=$2", [
        f.org,
        f.actor,
      ]);
      intercept.mockReset();
      await store.observeChanges("unchanged", async () => {
        expect(await update(f.actor, operations, commandId)).toMatchObject({
          organization: null,
          userErrors: [{ code: "MEMBER_NOT_FOUND", field: ["operations", "1", "userId"] }],
        });
      });
      expect([...media.links.values()]).toEqual([logoId]);
      expect((await organization()).logo_id).toBe(logoId);
      expect(logoCalls("prepare")).toHaveLength(1);
      expect(events).toEqual([]);
    });

    it("SC-ou4p bounds the preparation and retries a required release with one effect", async () => {
      const previous = await withLogo();
      const logoId = randomUUID();
      const commandId = v7();
      let unconfirmed = 3;
      const unconfirm = (operation: string) =>
        intercept.mockImplementation(async (_action, input) =>
          input.operation === operation && unconfirmed-- > 0
            ? { attachmentId: "unknown", code: "LINKED" }
            : undefined,
        );
      unconfirm("prepare");
      await expect(update(f.second, [fields({ logoId })], commandId)).rejects.toThrow(
        "Unconfirmed organization attachment",
      );
      expect(logoCalls("prepare")).toHaveLength(3);
      const [intent] = await rows(
        "SELECT * FROM iam.organization_logo_preparation WHERE command_id=$1",
        [commandId],
      );
      expect(intent).toMatchObject({ file_id: logoId, cancelled_at: null, released_at: null });
      expect((await organization()).logo_id).toBe(previous);

      unconfirmed = 3;
      unconfirm("release");
      expect(await update(f.second, [fields({ logoId })], commandId)).toMatchObject({
        organization: { id: f.org },
        userErrors: [],
      });
      const releases = logoCalls("release").map(({ input }) => input);
      expect(releases).toHaveLength(4);
      for (const release of releases) {
        expect(release).toEqual(releases[0]);
      }
      expect(releases[0]).toMatchObject({ fileId: previous, effectId: commandId + ":release" });
      expect([...media.links.values()]).toEqual([logoId]);

      media.calls.length = 0;
      intercept.mockImplementation(async () => {
        throw new Error("Attachment conflict");
      });
      await expect(update(f.second, [fields({ logoId: randomUUID() })])).rejects.toThrow(
        "Attachment conflict",
      );
      expect(logoCalls("prepare")).toHaveLength(1);
    });

    it("SC-gq37 recovers a role batch whose second event was not accepted", async () => {
      const operations = [
        updateRole(f.op, { displayName: "Operators" }),
        updateRole(f.opQ, { displayName: "Other operators" }),
      ];
      const commandId = v7();
      let accepted = 0;
      publish.mockImplementation(async () => {
        if (++accepted === 2) {
          throw new Error("reply lost");
        }
      });
      await expect(update(f.second, operations, commandId)).rejects.toThrow("reply lost");
      const committed = await store.snapshot();
      publish.mockReset();
      const attempts = events.map(({ eventId }) => eventId);
      expect(attempts).toHaveLength(1);
      const result = await update(f.second, operations, commandId);
      expect(result.operationResults).toMatchObject([
        { type: "roleUpdate", applied: true, entityId: f.op },
        { type: "roleUpdate", applied: true, entityId: f.opQ },
      ]);
      expect(events[0]!.eventId).toBe(attempts[0]);
      expect(events.map(({ payload }) => payload.roleId)).toEqual([f.op, f.opQ, undefined]);
      expect(publish.mock.calls[0]![0].eventId).toBe(attempts[0]);
      expect(updates()).toHaveLength(1);
      expect(await store.snapshot()).toEqual(committed);

      await rows(
        "DELETE FROM iam.user_role WHERE organization_id=$1 AND user_id=$2 AND domain='org'",
        [f.org, f.second],
      );
      expect(await update(f.second, operations, commandId)).toEqual(result);
      expect(await update(f.second, operations)).toMatchObject({
        organization: null,
        userErrors: [{ code: "FORBIDDEN" }],
      });
    });

    it("SC-om17 an ownership acceptance and a profile change name different entities", async () => {
      const { proposalId, sessionId } = await store.freshProposal(f);
      const operations = [
        fields({ displayName: "Changed" }),
        { type: "ownership", command: { ...org(), proposalId, newOwnerId: f.second } },
      ];
      const { operationResults } = await update(f.second, operations, v7(), { sessionId });
      expect(operationResults).toMatchObject([
        { type: "fields", applied: true, entityId: f.org },
        { type: "ownership", applied: true, entityId: f.second },
      ]);
      const [event] = updates();
      expect(event!.audit.operations.map(({ target }: any) => target)).toEqual([
        { type: "Organization", id: f.org },
        { type: "User", id: f.second },
      ]);
      expect([...event!.payload.affectedUserIds].sort()).toEqual([f.owner, f.second].sort());
    });

    describe("member access", () => {
      it("SC-ag16 a failed grant keeps the previous profile and access", async () => {
        const { error } = await statements(
          () =>
            update(f.second, [
              fields({ displayName: "Changed" }),
              member("memberAccessGrant", f.target, "org", "member"),
            ]),
          /insert into "iam"\."user_role"/i,
        );
        expect(error).toBeDefined();
        expect(await organization()).toMatchObject({ display_name: f.org });
        expect((await assignments(f.target)).map(({ domain }) => domain)).not.toContain("org");
        expect(events).toEqual([]);
      });

      it("SC-ar16 SC-q6ft a grant never replaces or repeats the current role", async () => {
        const before = await assignments(f.target);
        await store.observeChanges("unchanged", async () => {
          expect(
            await update(f.second, [member("memberAccessGrant", f.target, f.projectP, "viewer")]),
          ).toMatchObject({
            organization: null,
            operationResults: [{ applied: false }],
            userErrors: [{ code: "CONFLICT", field: ["operations", "0", "role"] }],
          });
          for (const type of ["memberAccessGrant", "memberRoleChange"]) {
            expect(
              await update(f.second, [member(type, f.target, f.projectP, "operator")]),
            ).toMatchObject({
              organization: { id: f.org },
              operationResults: [{ applied: false, errors: [] }],
              userErrors: [],
            });
          }
        });
        expect(await assignments(f.target)).toEqual(before);
        expect(before.find(({ id }) => id === f.assignmentId)).toMatchObject({
          granted_by: f.owner,
        });
        expect(events).toEqual([]);
      });

      it("SC-ar17 SC-ar18 SC-ar19 an interrupted grant stays retryable and is applied once", async () => {
        const operations = [member("memberAccessGrant", f.target, "org", "member")];
        const commandId = v7();
        const before = await store.snapshot();
        const { error } = await statements(() => update(f.second, operations, commandId), RESULT);
        expect(error).toBeDefined();
        expect(await store.snapshot()).toEqual(before);
        expect(await allowed(f.target, "org", "org.profile", "read")).toBe(false);

        // One lost connection is retried inside the same execution and is not a rejection.
        const { result } = await statements(
          () => update(f.second, operations, commandId),
          /insert into "iam"\."user_role"/i,
          { times: 1, details: { code: "08006" } },
        );
        expect(result).toMatchObject({ operationResults: [{ applied: true }], userErrors: [] });
        expect(await allowed(f.target, "org", "org.profile", "read")).toBe(true);
        const granted = await assignments(f.target);
        expect(granted.filter(({ domain }) => domain === "org")).toHaveLength(1);
        expect(await update(f.second, operations, commandId)).toEqual(result);
        expect(await assignments(f.target)).toEqual(granted);
        expect(updates()).toHaveLength(1);
      });

      it("SC-mi18 SC-mi19 an invitation grants both domains or nothing", async () => {
        const invited = f.foreignOwner;
        const operations = [
          invite(
            invited,
            { domain: "org", role: "member" },
            { domain: f.projectP, role: "operator" },
          ),
        ];
        const commandId = v7();
        const before = await store.snapshot();
        const { error } = await statements(
          () => update(f.owner, operations, commandId),
          /insert into "iam"\."user_role"/i,
          { skip: 1 },
        );
        expect(error).toBeDefined();
        expect(await store.snapshot()).toEqual(before);
        expect(await membership(invited)).toEqual([]);

        expect(await update(f.owner, operations, commandId)).toMatchObject({ userErrors: [] });
        expect(await membership(invited)).toMatchObject([{ is_owner: false }]);
        expect(await assignments(invited)).toMatchObject([
          { domain: "org", name: "member" },
          { domain: f.projectP, name: "operator" },
        ]);
        expect(await allowed(invited, "org", "org.profile", "read")).toBe(true);
        expect(await allowed(invited, f.projectP, "project.data", "read")).toBe(true);
      });

      it("SC-7zrd refuses a recipient who stops being eligible after the lookup", async () => {
        const invited = f.foreignOwner;
        for (const change of [
          "email='moved-' || id || '@example.test'",
          "status='blocked'",
          "email_verified=false",
        ]) {
          afterPreparation(() =>
            rows("UPDATE iam.auth_user SET " + change + " WHERE id=$1", [invited]),
          );
          expect(
            await update(f.second, [
              fields({ logoId: randomUUID() }),
              invite(invited, { domain: "org", role: "member" }),
            ]),
          ).toMatchObject({
            organization: null,
            userErrors: [{ code: "USER_NOT_FOUND", field: ["operations", "1", "email"] }],
          });
          expect(await membership(invited)).toEqual([]);
          expect(await assignments(invited)).toEqual([]);
          await rows(
            `UPDATE iam.auth_user SET email=id || '@example.test',status='active',
             email_verified=true WHERE id=$1`,
            [invited],
          );
        }
      });

      it("SC-mc11 SC-mc18 SC-mc19 replaces one project role or keeps it", async () => {
        await rows("UPDATE iam.user_role SET role_id=$2 WHERE id=$1", [f.assignmentId, f.viewer]);
        await rows("UPDATE iam.role_permission SET action='write' WHERE role_id=$1", [f.op]);
        const operations = [member("memberRoleChange", f.target, f.projectP, "operator")];
        const commandId = v7();
        const reads = () => allowed(f.target, f.projectP, "project.profile", "read");
        const writes = () => allowed(f.target, f.projectP, "project.data", "write");
        const before = await store.snapshot();
        const { error } = await statements(() => update(f.actor, operations, commandId), RESULT);
        expect(error).toBeDefined();
        expect(await store.snapshot()).toEqual(before);
        expect([await reads(), await writes()]).toEqual([true, false]);

        const others = (await assignments(f.target)).filter(({ id }) => id !== f.assignmentId);
        expect(await update(f.actor, operations, commandId)).toMatchObject({
          operationResults: [{ applied: true, entityId: f.assignmentId }],
        });
        expect([await reads(), await writes()]).toEqual([false, true]);
        const after = await assignments(f.target);
        expect(after.filter(({ domain }) => domain === f.projectP)).toMatchObject([
          { id: f.assignmentId, name: "operator" },
        ]);
        expect(after.filter(({ id }) => id !== f.assignmentId)).toEqual(others);
        const self = [member("memberRoleChange", f.actor, f.projectP, "viewer")];
        expect(await update(f.actor, self)).toMatchObject({ userErrors: [{ code: "FORBIDDEN" }] });
      });

      it("SC-mc14 SC-mr15 protects the last system administrator of an ownerless organization", async () => {
        const isolated = await seed(store.db, true);
        f = isolated;
        await rows(
          "DELETE FROM iam.user_role WHERE organization_id=$1 AND user_id=$2 AND domain='org'",
          [f.org, f.second],
        );
        await store.observeChanges("unchanged", async () => {
          for (const operation of [
            member("memberRoleChange", f.owner, "org", "member"),
            member("memberRemove", f.owner),
          ]) {
            expect(await update(f.actor, [operation])).toMatchObject({
              organization: null,
              userErrors: [{ code: "CANNOT_CHANGE_LAST_ADMIN_ROLE" }],
            });
          }
        });
        expect(await assignments(f.owner)).toMatchObject([{ domain: "org", name: "admin" }]);
      });

      it("SC-d8lp keeps one system administrator when both are revoked at once", async () => {
        f = await seed(store.db, true);
        const administers = (userId: string) => allowed(userId, "org", "org.members", "admin");
        const administrators = [f.owner, f.second];
        const results = await Promise.all(
          administrators.map((userId) =>
            update(f.actor, [member("memberAccessRemove", userId, "org")]),
          ),
        );
        const refused = results.flatMap(({ userErrors }) => userErrors);
        expect(refused).toMatchObject([{ code: "CANNOT_CHANGE_LAST_ADMIN_ROLE" }]);
        const last = administrators[results.findIndex(({ userErrors }) => userErrors.length)]!;
        const kept = [await assignments(last), await membership(last)];
        expect(kept).toMatchObject([[{ domain: "org", name: "admin" }], [{ user_id: last }]]);
        await store.observeChanges("unchanged", async () => {
          expect(await update(f.actor, [member("memberAccessRemove", last, "org")])).toMatchObject({
            organization: null,
            userErrors: [{ code: "CANNOT_CHANGE_LAST_ADMIN_ROLE" }],
          });
        });
        expect(await Promise.all(administrators.map(administers))).toEqual(
          administrators.map((userId) => userId === last),
        );
      });

      it("SC-mc15 SC-mc21 demotes the only project administrator, also when it is the owner", async () => {
        await rows(
          "DELETE FROM iam.user_role WHERE organization_id=$1 AND domain=$2 AND role_id=$3",
          [f.org, f.projectP, f.projectAdmin],
        );
        const id = v7();
        await rows(
          `INSERT INTO iam.user_role(id,organization_id,domain,role_id,user_id)
           VALUES ($1,$2,$3,$4,$5)`,
          [id, f.org, f.projectP, f.projectAdmin, f.owner],
        );
        const before = await assignments(f.owner);
        const owner = await membership(f.owner);
        expect(
          await update(f.second, [member("memberRoleChange", f.owner, f.projectP, "viewer")]),
        ).toMatchObject({ operationResults: [{ applied: true }], userErrors: [] });
        const after = await assignments(f.owner);
        expect(after.find((row) => row.id === id)).toMatchObject({ name: "viewer" });
        expect(after.filter((row) => row.id !== id)).toEqual(before.filter((row) => row.id !== id));
        expect(after).toContainEqual(expect.objectContaining({ domain: "org", name: "admin" }));
        expect(await membership(f.owner)).toEqual(owner);
        expect(owner).toMatchObject([{ is_owner: true }]);
      });

      it("SC-ma11 SC-ma18 SC-ma19 revokes one assignment once", async () => {
        const operations = [member("memberAccessRemove", f.target, f.projectP)];
        const commandId = v7();
        const reads = () => allowed(f.target, f.projectP, "project.data", "read");
        const before = await store.snapshot();
        const { error } = await statements(() => update(f.actor, operations, commandId), RESULT);
        expect(error).toBeDefined();
        expect(await store.snapshot()).toEqual(before);
        expect(await reads()).toBe(true);

        const result = await update(f.actor, operations, commandId);
        expect(result.operationResults).toMatchObject([
          { applied: true, entityId: f.assignmentId },
        ]);
        expect(await reads()).toBe(false);
        expect(await assignments(f.target)).toMatchObject([{ id: f.qAssignment }]);
        await store.observeChanges("unchanged", async () => {
          expect(await update(f.actor, operations, commandId)).toEqual(result);
        });
        const self = [member("memberAccessRemove", f.actor, f.projectP)];
        expect(await update(f.actor, self)).toMatchObject({ userErrors: [{ code: "FORBIDDEN" }] });
      });

      it("SC-ma15 SC-mr14 keeps the owner and the owner's organization access", async () => {
        await store.observeChanges("unchanged", async () => {
          expect(
            await update(f.second, [member("memberAccessRemove", f.owner, "org")]),
          ).toMatchObject({
            organization: null,
            userErrors: [{ code: "CANNOT_CHANGE_OWNER_ROLE" }],
          });
          expect(await update(f.second, [member("memberRemove", f.owner)])).toMatchObject({
            organization: null,
            userErrors: [{ code: "CANNOT_REMOVE_OWNER" }],
          });
        });
        expect(await assignments(f.owner)).toMatchObject([{ domain: "org", name: "admin" }]);
        expect(await membership(f.owner)).toMatchObject([{ is_owner: true }]);
      });

      it("SC-ma16 SC-mr17 releases the last project administrator", async () => {
        await rows(
          "DELETE FROM iam.user_role WHERE organization_id=$1 AND domain=$2 AND role_id=$3",
          [f.org, f.projectP, f.projectAdmin],
        );
        const promote = () =>
          rows(
            `INSERT INTO iam.user_role(id,organization_id,domain,role_id,user_id)
             VALUES ($1,$2,$3,$4,$5)
             ON CONFLICT (user_id,organization_id,domain) DO UPDATE SET role_id=excluded.role_id`,
            [v7(), f.org, f.projectP, f.projectAdmin, f.target],
          );
        await promote();
        expect(
          await update(f.second, [member("memberAccessRemove", f.target, f.projectP)]),
        ).toMatchObject({ operationResults: [{ applied: true }] });
        expect(await membership(f.target)).toHaveLength(1);
        expect(await assignments(f.target)).toMatchObject([{ id: f.qAssignment }]);

        await promote();
        expect(await update(f.second, [member("memberRemove", f.target)])).toMatchObject({
          operationResults: [{ applied: true }],
          userErrors: [],
        });
        expect(await membership(f.target)).toEqual([]);
        expect(await assignments(f.target)).toEqual([]);
      });

      it("SC-mr16 SC-mr19 SC-h4vz removes another administrator once", async () => {
        const operations = [member("memberRemove", f.second)];
        await rows(
          `INSERT INTO iam.user_role(id,organization_id,domain,role_id,user_id)
           VALUES ($1,$2,$3,$4,$5)`,
          [v7(), f.org, f.projectP, f.op, f.second],
        );
        const [removed] = await membership(f.second);
        const owner = [await membership(f.owner), await assignments(f.owner)];
        const commandId = v7();
        const before = await store.snapshot();
        const { error } = await statements(() => update(f.owner, operations, commandId), RESULT);
        expect(error).toBeDefined();
        expect(await store.snapshot()).toEqual(before);

        const result = await update(f.owner, operations, commandId);
        expect(result.operationResults).toMatchObject([{ applied: true, entityId: removed.id }]);
        expect(await membership(f.second)).toEqual([]);
        expect(await assignments(f.second)).toEqual([]);
        expect([await membership(f.owner), await assignments(f.owner)]).toEqual(owner);
        expect(owner[1]).toMatchObject([{ domain: "org", name: "admin" }]);

        expect(await update(f.owner, operations, commandId)).toEqual(result);
        expect(await update(f.owner, operations)).toMatchObject({
          organization: null,
          userErrors: [{ code: "NOT_FOUND" }],
        });
      });
    });

    describe("roles", () => {
      it("SC-rc12 SC-rc19 creates a role with its permissions or not at all", async () => {
        const operations = [createRole("auditor", f.projectP, "project.data", "project.profile")];
        await store.observeChanges("unchanged", async () => {
          expect(await update(f.target, operations)).toMatchObject({
            organization: null,
            operationResults: [{ applied: false }],
            userErrors: [{ code: "FORBIDDEN" }],
          });
        });
        const { error, texts } = await statements(
          () => update(f.owner, operations),
          /insert into "iam"\."role_permission"/i,
        );
        expect(error).toBeDefined();
        expect(texts.some((text) => /insert into "iam"\."role"/i.test(text))).toBe(true);
        expect(await rows("SELECT id FROM iam.role WHERE name='auditor'")).toEqual([]);
        expect(events).toEqual([]);
      });

      it("SC-rb19 keeps equal names of different projects and actors apart", async () => {
        const inP = [createRole("auditor", f.projectP, "project.data")];
        const inQ = [createRole("auditor", f.projectQ, "project.data")];
        const commandId = v7();
        const first = await update(f.actor, inP, commandId);
        const second = await update(f.owner, inQ);
        expect([first.userErrors, second.userErrors]).toEqual([[], []]);
        const [one, two] = [first, second].map((result) => result.operationResults[0]!.entityId!);
        expect(one).not.toBe(two);
        expect([await role(one!), await role(two!)]).toMatchObject([
          { domain: f.projectP, name: "auditor" },
          { domain: f.projectQ, name: "auditor" },
        ]);
        expect(await update(f.actor, inP, commandId)).toEqual(first);
        expect(await update(f.owner, inP, commandId)).toMatchObject({
          organization: null,
          userErrors: [{ code: "DUPLICATE", field: ["operations", "0", "name"] }],
        });
        expect(await rows("SELECT id FROM iam.role WHERE name='auditor'")).toHaveLength(2);
      });

      it("SC-ru12 SC-ru18 changes only an own role and restores it after a failure", async () => {
        const foreign = [await role(f.opR), await permissions(f.opR)];
        const change = {
          displayName: "Changed",
          permissions: [{ resource: "project.profile", action: "read" }],
        };
        expect(await update(f.second, [updateRole(f.opR, change)])).toMatchObject({
          organization: null,
          userErrors: [{ code: "NOT_FOUND" }],
        });
        expect([await role(f.opR), await permissions(f.opR)]).toEqual(foreign);

        const own = [await role(f.op), await permissions(f.op)];
        const { error, texts } = await statements(
          () => update(f.second, [updateRole(f.op, change)]),
          /insert into "iam"\."role_permission"/i,
        );
        expect(error).toBeDefined();
        expect(texts.some((text) => /delete from "iam"\."role_permission"/i.test(text))).toBe(true);
        expect([await role(f.op), await permissions(f.op)]).toEqual(own);
      });

      it("SC-rd16 keeps the role, permissions and assignments when the deletion fails", async () => {
        const before = await store.snapshot();
        const { error, texts } = await statements(
          () => update(f.second, [{ type: "roleDelete", command: { ...org(), roleId: f.op } }]),
          /delete from "iam"\."role" /i,
        );
        expect(error).toBeDefined();
        expect(texts.some((text) => /delete from "iam"\."user_role"/i.test(text))).toBe(true);
        expect(await store.snapshot()).toEqual(before);
        expect(events).toEqual([]);
      });
    });

    it("SC-j3vw an assignment is revoked with its role or finds no role", async () => {
      const grant = () =>
        update(f.owner, [member("memberAccessGrant", f.second, f.projectP, "operator")]);
      const remove = () =>
        update(f.second, [{ type: "roleDelete", command: { ...org(), roleId: f.op } }]);
      const holders = async () =>
        (await rows("SELECT user_id FROM iam.user_role WHERE role_id=$1", [f.op])).length;
      const race = <T>(first: () => Promise<any>, second: () => Promise<T>) =>
        contend(db.pool, repository.txManager as never, first, second, false);

      const late: any = await race(async () => {
        expect(await remove()).toMatchObject({ userErrors: [] });
      }, grant);
      expect(late).toMatchObject({
        operationResults: [{ applied: false }],
        userErrors: [{ code: "ROLE_NOT_FOUND" }],
      });
      expect(await holders()).toBe(0);

      f = await seed(store.db);
      const removed: any = await race(async () => {
        expect(await grant()).toMatchObject({
          operationResults: [{ applied: true }],
          userErrors: [],
        });
      }, remove);
      expect(removed).toMatchObject({ operationResults: [{ applied: true }], userErrors: [] });
      expect(await holders()).toBe(0);
    });

    it("SC-s6ka an edit commits before the cutoff or observes the closed organization", async () => {
      const cutOff = (run: (text: string) => Promise<unknown>) =>
        run(`UPDATE iam.organization SET lifecycle_state='PENDING_DELETION',
          request_id=gen_random_uuid(),cutoff_at=now(),
          purge_deadline_at=now()+interval '720 hours' WHERE id='${f.org}'`);
      const logoId = randomUUID();
      const commandId = v7();
      publish.mockRejectedValueOnce(new Error("Events unavailable"));
      await expect(update(f.second, [fields({ logoId })], commandId)).rejects.toThrow(
        "Events unavailable",
      );
      media.calls.length = 0;
      const late = await contend(
        db.pool,
        repository.txManager as never,
        () => cutOff((text) => repository.txManager.getConnection().execute(text)),
        () => update(f.second, [fields({ displayName: "Late" })]),
        false,
      );
      expect(late).toMatchObject({ organization: null, userErrors: [expect.anything()] });
      expect(await update(f.second, [fields({ logoId })], commandId)).toMatchObject({
        organization: { id: f.org },
      });
      expect(updates()).toHaveLength(1);
      const reopened = await update(f.second, [fields({ logoId: randomUUID() })]);
      expect(reopened).toMatchObject({ organization: null, userErrors: [expect.anything()] });
      expect(media.calls).toEqual([]);
      expect(await organization()).toMatchObject({
        lifecycle_state: "PENDING_DELETION",
        display_name: f.org,
        logo_id: logoId,
      });
    });
  });

  describe("purge", () => {
    async function due(projectId?: string) {
      const table = projectId ? "iam.project" : "iam.organization";
      await rows(
        `UPDATE ${table} SET lifecycle_state='PENDING_DELETION',request_id=$2,
         cutoff_at=now()-interval '720 hours',purge_deadline_at=now() WHERE id=$1`,
        [projectId ?? f.org, randomUUID()],
      );
      const jobs = await dueRequests(store.db);
      return jobs.find((job) => job.organizationId === f.org && job.projectId === projectId)!;
    }
    const purge = (job: Job, commandId: string) =>
      workflows.purgeTenant.run({ job }, { ...purgeContext, commandId, requestHash: "purge" });
    const row = async (table: "project" | "organization", id: string) =>
      (await rows(`SELECT * FROM iam.${table} WHERE id=$1`, [id]))[0];
    const roles = (domain: string) =>
      rows("SELECT * FROM iam.role WHERE organization_id=$1 AND domain=$2 ORDER BY id", [
        f.org,
        domain,
      ]);
    const access = () => allowed(f.second, f.projectP, "project.profile", "read");
    const unavailable = (failing: string) =>
      intercept.mockImplementation(async (action) => {
        if (action === failing) {
          throw new runtime.RetryableError("Media unavailable");
        }
        return undefined;
      });

    it("SC-c2y6 SC-g4m9 SC-m4q7 waits for Media and always unlinks a project", async () => {
      const job = await due(f.p);
      const commandId = v7();
      unavailable("media.deleteAssetGroup");
      await expect(purge(job, commandId)).rejects.toThrow("Media unavailable");
      expect(actions().length).toBeGreaterThan(1);
      expect(events).toEqual([]);
      expect(await access()).toBe(false);
      expect(
        await repository.project.findIdentityById({ organizationId: f.org, id: f.p }),
      ).toBeNull();

      // Media holds no group of this project, so its removal has nothing to do.
      intercept.mockReset();
      media.calls.length = 0;
      expect(media.groups.size).toBe(0);
      await purge(job, commandId);
      expect(media.calls).toEqual([
        { action: "media.deleteAssetGroup", input: { ownerType: "project", ownerId: f.p } },
        {
          action: "media.entityDeleted",
          input: { entityRef: { service: "project", entityType: "project", entityId: f.p } },
        },
      ]);
      expect(events).toMatchObject([{ eventType: "projectDeleted", payload: { projectId: f.p } }]);
    });

    it("SC-n8f4 a role that cannot be removed keeps the project closed", async () => {
      const job = await due(f.p);
      const commandId = v7();
      const before = await roles(f.projectP);
      const { error } = await statements(
        () => purge(job, commandId),
        /delete from ("iam"\."role"|iam\.role) /i,
      );
      expect(error).toBeDefined();
      expect(await roles(f.projectP)).toEqual(before);
      expect(await row("project", f.p)).toMatchObject({
        lifecycle_state: "PURGING",
        deleted_at: null,
      });
      expect(await access()).toBe(false);
      expect(events).toEqual([]);
      const cleanup = actions();
      await purge(job, commandId);
      expect(actions()).toEqual(cleanup);
      expect(await roles(f.projectP)).toEqual([]);
      expect(events).toHaveLength(1);
    });

    it("SC-l2r6 SC-p6k1 resumes the publication without repeating the deletion", async () => {
      const job = await due(f.p);
      const commandId = v7();
      const { error } = await statements(
        () => purge(job, commandId),
        /delete from ("iam"\."role"|iam\.role) /i,
      );
      expect(error).toBeDefined();
      const cleanup = actions();
      expect(cleanup).toEqual(["media.deleteAssetGroup", "media.entityDeleted"]);
      await rows(
        `UPDATE iam.organization SET lifecycle_state='PENDING_DELETION',request_id=$2,
         cutoff_at=now(),purge_deadline_at=now()+interval '720 hours' WHERE id=$1`,
        [f.org, randomUUID()],
      );
      publish.mockRejectedValue(new Error("Events unavailable"));
      await expect(purge(job, commandId)).rejects.toThrow("Events unavailable");
      const deleted = await row("project", f.p);
      expect(deleted.deleted_at).not.toBeNull();
      const attempted = publish.mock.calls.map(([{ eventId }]) => eventId);
      publish.mockReset();
      await purge(job, commandId);
      expect(events).toMatchObject([{ eventType: "projectDeleted", eventId: attempted[0] }]);
      expect(publish).toHaveBeenCalledTimes(1);
      expect(actions()).toEqual(cleanup);
      expect(await row("project", f.p)).toMatchObject({
        lifecycle_state: "PURGED",
        deleted_at: deleted.deleted_at,
      });
    });

    it("SC-od16 SC-od20 retries Media and the removal of applications behind the claim", async () => {
      const { application } = await repository.applicationAuthConfiguration.provisionApplication({
        organizationId: f.org,
        name: "store",
        displayName: "Store",
      });
      const stored = async () =>
        (await rows("SELECT * FROM iam.application WHERE id=$1", [application.id]))[0];
      const job = await due();
      const commandId = v7();
      intercept.mockImplementation(async (action, { ownerType }) => {
        if (action === "media.deleteAssetGroup" && ownerType === "organization") {
          throw new runtime.RetryableError("Media unavailable");
        }
        return undefined;
      });
      await expect(purge(job, commandId)).rejects.toThrow("Media unavailable");
      expect(
        media.calls.filter(({ input }) => input.ownerType === "organization").length,
      ).toBeGreaterThan(1);
      expect(await access()).toBe(false);
      intercept.mockReset();

      const { error } = await statements(
        () => purge(job, commandId),
        /update "iam"\."application"/i,
      );
      expect(error).toBeDefined();
      expect(await stored()).toMatchObject({ deleted_at: null });
      expect(await row("organization", f.org)).toMatchObject({
        lifecycle_state: "PURGING",
        deleted_at: null,
      });
      expect(await access()).toBe(false);
      expect(events).toEqual([]);
      const cleanup = actions();
      await purge(job, commandId);
      expect(actions()).toEqual(cleanup);
      expect((await stored()).deleted_at).not.toBeNull();
      expect(await row("organization", f.org)).toMatchObject({ lifecycle_state: "PURGED" });
      expect(events.filter(({ eventType }) => eventType === "organization.purged")).toHaveLength(1);
    });

    it("SC-od18 cleans two projects in ID order before the organization", async () => {
      const job = await due();
      await purge(job, v7());
      const ids = [f.p, f.q].sort();
      const unlink = (service: string, entityType: string, entityId: string) => ({
        action: "media.entityDeleted",
        input: { entityRef: { service, entityType, entityId } },
      });
      expect(media.calls).toEqual([
        ...ids.flatMap((ownerId) => [
          { action: "media.deleteAssetGroup", input: { ownerType: "project", ownerId } },
          unlink("project", "project", ownerId),
        ]),
        { action: "media.closeLogoOwner", input: { organizationId: f.org } },
        {
          action: "media.deleteAssetGroup",
          input: { ownerType: "organization", ownerId: f.org },
        },
        unlink("iam", "organization", f.org),
      ]);
      expect(publish).toHaveBeenCalledTimes(3);
      expect(events.map(({ eventType, payload }) => [eventType, payload.projectId])).toEqual([
        ...ids.map((id) => ["projectDeleted", id]),
        ["organization.purged", undefined],
      ]);
    });
  });
});
