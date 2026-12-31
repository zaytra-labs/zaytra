import { randomUUID } from "node:crypto";
import { decodeJwt } from "jose";
import { hashContent } from "../../../../../packages/workflow-runtime/src/idempotency/index.js";
import {
  ApplicationRealmUsersDocument,
  ApplicationUserOperationAction as UserAction,
} from "../../../../codegen/graphql.js";
import {
  applicationRealm,
  LOGIN_SCOPE,
  type ApplicationRealm,
} from "../../../../fixtures/application-realm.js";
import { brokerClient } from "../../../../fixtures/broker.js";
import { query, workflowHistory } from "../../../../fixtures/database.js";
import { graphql } from "../../../../fixtures/graphql.js";
import { expect, recordWorkflowExecution, zaytraTest } from "../../../../fixtures/testing.js";
import { finishedWorkflows } from "../../../../fixtures/workflows.js";

interface Databases {
  business: string;
  zaytra_dbos: string;
}

/** The stored events of a user of the realm, and the facts that IAM passed to its workflows. */
async function userEvents(databases: Databases, realm: ApplicationRealm, userId: string) {
  const [{ organization_id: organizationId }] = await query(
    databases.business,
    "SELECT organization_id FROM iam.application WHERE id=$1",
    [realm.applicationId],
  );
  const read = (eventType: string) =>
    query(
      databases.business,
      `SELECT * FROM public.domain_events
       WHERE subject_type='applicationUser' AND subject_id=$1 AND event_type=$2
       ORDER BY event_sequence`,
      [userId, eventType],
    );
  const wait = async (eventType: string, count: number) => {
    await expect.poll(async () => (await read(eventType)).length, { timeout: 20_000 }).toBe(count);
    return read(eventType);
  };
  /** The tenant, the subject and the actor that every event of the user has. */
  const envelope = {
    source: "iam",
    scope_type: "organization",
    scope_id: organizationId,
    subject_type: "applicationUser",
    subject_id: userId,
    actor_type: "service",
    actor_id: "iam",
    user_id: null,
  };
  const identity = { applicationId: realm.applicationId, applicationUserId: userId };
  /** The IDs of all executions of a lifecycle workflow for the user, once all have succeeded. */
  const executions = async (workflow: string): Promise<string[]> => {
    const rows = () =>
      query(
        databases.zaytra_dbos,
        `SELECT workflow_uuid AS id, status FROM ${workflowHistory} w
         WHERE attributes->>'zaytraOperation'=$1 AND inputs LIKE '%' || $2 || '%'`,
        [`iam.${workflow}`, userId],
      );
    await expect
      .poll(async () => (await rows()).every(({ status }) => status === "SUCCESS"), {
        timeout: 20_000,
      })
      .toBe(true);
    return (await rows()).map(({ id }) => id);
  };
  return { organizationId, read, wait, envelope, identity, executions };
}

/** Passes a fact to a lifecycle workflow with the identity that IAM gives it after the commit. */
const lifecycleFact = (
  workflow: string,
  organizationId: string,
  params: { applicationId: string; applicationUserId: string; [field: string]: unknown },
) => ({
  operation: `iam.${workflow}`,
  sourceService: "iam",
  organizationId,
  params,
  idempotency: {
    source: "content",
    resourceId: `${params.applicationId}:${params.applicationUserId}`,
    operation: workflow,
    contentHash: hashContent(params),
  },
});

const signUp = async (realm: ApplicationRealm, scope?: string) => {
  const user = realm.newUser();
  const tokens = await realm.tokens("sign-up", user, scope);
  const { sub, sid } = decodeJwt(tokens.id_token) as { sub: string; sid: string };
  return { ...user, id: sub, sessionId: sid, tokens };
};

/** Neither the event nor its metadata contains these private values. */
function expectNoSecrets(events: unknown[], secrets: string[]) {
  const text = JSON.stringify(events);
  expect(secrets.filter((secret) => text.includes(secret)).length).toBe(0);
}

zaytraTest(
  {
    sc: ["SC-ac13", "SC-ac14"],
    surface:
      "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/password/sign-up",
    workflows: ["iam.applicationUpdate", "iam.applicationUserCreatedEvent"],
    aspects: ["happy-path", "idempotency"],
    title: "a registration publishes one event that only identifies the user",
  },
  async ({ request, endpoints }) => {
    const realm = await applicationRealm(request, endpoints);
    const user = await signUp(realm);
    const events = await userEvents(endpoints.databases, realm, user.id);
    const [created] = await events.wait("applicationUserCreated", 1);
    expect(created).toMatchObject({ ...events.envelope, payload: events.identity });
    expect(created.payload).toEqual(events.identity);
    expectNoSecrets(
      [created],
      [user.email, user.password, user.sessionId, user.tokens.access_token, "Ada"],
    );

    // The account and every session report the same creation fact.
    await realm.tokens("sign-in", user);
    expect(await events.executions("applicationUserCreatedEvent")).toHaveLength(1);
    expect(await events.read("applicationUserCreated")).toHaveLength(1);
    recordWorkflowExecution({ workflow: "iam.applicationUserCreatedEvent", ok: true });
    // The realm accepts passwords because its update has finished.
    await finishedWorkflows(endpoints.databases.zaytra_dbos, realm.owner, "iam.applicationUpdate");
  },
);

zaytraTest(
  {
    sc: ["SC-as11", "SC-as12", "SC-as13", "SC-as15"],
    surface: "Mutation.applicationUpdate",
    workflow: "iam.applicationUserStatusChangedEvent",
    aspects: ["happy-path", "idempotency"],
    title: "every actual status transition is published once and in order",
  },
  async ({ request, endpoints }) => {
    const realm = await applicationRealm(request, endpoints);
    const user = await signUp(realm);
    const events = await userEvents(endpoints.databases, realm, user.id);
    const type = "applicationUserStatusChanged";
    const listed = await graphql(
      request,
      endpoints.gateway,
      ApplicationRealmUsersDocument,
      { by: { id: realm.owner.organizationId }, id: realm.app.id },
      realm.owner.headers,
    );
    const userId = listed.organization!.application!.users.edges[0]!.node.id;
    const change = (action: UserAction) => ({ action, userId });

    const before = Date.now();
    await realm.apply({ users: [change(UserAction.Block)] });
    const after = Date.now();
    const [blocked] = await events.wait(type, 1);
    expect(blocked).toMatchObject(events.envelope);
    expect(blocked.payload).toEqual({
      ...events.identity,
      previousStatus: "active",
      status: "blocked",
      changedAt: expect.any(String),
    });
    const changedAt = Date.parse(blocked.payload.changedAt);
    expect(changedAt).toBeGreaterThanOrEqual(before);
    expect(changedAt).toBeLessThanOrEqual(after);
    expectNoSecrets(
      [blocked],
      [user.email, user.sessionId, user.tokens.access_token, user.tokens.refresh_token],
    );
    expect((await realm.refresh(user.tokens.refresh_token)).status()).toBe(400);

    // Two operations differ from the command above, so this is not its retry.
    await realm.apply({ users: [change(UserAction.Block), change(UserAction.Block)] });
    await realm.apply({ users: [change(UserAction.Unblock)] });
    const [first, second] = await events.wait(type, 2);
    expect(first).toMatchObject({ event_id: blocked.event_id, payload: blocked.payload });
    expect(second.payload).toMatchObject({ previousStatus: "blocked", status: "active" });
    expect(second.event_sequence).toBeGreaterThan(first.event_sequence);
    expect(await events.executions("applicationUserStatusChangedEvent")).toHaveLength(2);
    recordWorkflowExecution({ workflow: "iam.applicationUserStatusChangedEvent", ok: true });
  },
);

zaytraTest(
  {
    sc: ["SC-au11", "SC-au12", "SC-au13", "SC-au14", "SC-au16"],
    surfaces: [
      "POST /auth/applications/{applicationId}/headless/v1/account/email/change",
      "POST /auth/applications/{applicationId}/headless/v1/account/password/change",
      "POST /auth/applications/{applicationId}/headless/v1/account/profile/update",
    ],
    workflow: "iam.applicationUserUpdatedEvent",
    aspects: ["happy-path", "idempotency"],
    title: "a change of the public user is published once, without the old and new values",
  },
  async ({ request, endpoints }) => {
    const database = endpoints.databases.business;
    const realm = await applicationRealm(request, endpoints);
    const scope = LOGIN_SCOPE + " account.credentials.write account.profile.write";
    const user = await signUp(realm, scope);
    const events = await userEvents(endpoints.databases, realm, user.id);
    const type = "applicationUserUpdated";
    const { password } = realm.newUser();
    const { email } = realm.newUser();

    const passwordChanged = await realm.account("password/change", user.tokens.access_token, {
      currentPassword: user.password,
      newPassword: password,
    });
    expect(passwordChanged.status()).toBe(200);
    const signedIn = await realm.tokens("sign-in", { email: user.email, password }, scope);
    const emailChanged = await realm.account("email/change", signedIn.access_token, {
      currentPassword: password,
      newEmail: email,
    });
    expect(emailChanged.status()).toBe(200);
    expect(await emailChanged.json()).toEqual({ status: "email_changed" });
    const [{ updated_at: updatedAt }] = await query(
      database,
      `SELECT to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated_at
       FROM iam.auth_user WHERE id=$1`,
      [user.id],
    );

    // The new password and the sign-in came first: they published nothing.
    const [changed] = await events.wait(type, 1);
    expect(changed).toMatchObject(events.envelope);
    expect(changed.payload).toEqual({
      ...events.identity,
      changedFields: ["email", "emailVerified"],
      updatedAt,
    });
    expectNoSecrets([changed], [user.email, email, user.password, password]);
    const current = await graphql(
      request,
      endpoints.gateway,
      ApplicationRealmUsersDocument,
      { by: { id: realm.owner.organizationId }, id: realm.app.id },
      realm.owner.headers,
    );
    expect(current.organization!.application!.users.edges.map(({ node }) => node)).toEqual([
      expect.objectContaining({ email, emailVerified: false }),
    ]);

    const original = await events.executions("applicationUserUpdatedEvent");
    expect(original).toHaveLength(1);
    const repeated = await brokerClient(request, endpoints).run(
      lifecycleFact("applicationUserUpdatedEvent", events.organizationId, {
        ...events.identity,
        organizationId: events.organizationId,
        changedFields: changed.payload.changedFields,
        updatedAt: changed.payload.updatedAt,
      }),
    );
    expect(repeated.workflowId).toBe(original[0]);

    // A later change is a barrier: a second event of the first change would precede it.
    const renewed = await realm.tokens("sign-in", { email, password }, scope);
    const rename = async (firstName: string, lastName: string) => {
      const renamed = await realm.account("profile/update", renewed.access_token, {
        firstName,
        lastName,
      });
      expect(renamed.status()).toBe(200);
      expect(await renamed.json()).toEqual({ status: "profile_updated" });
    };
    await rename("Grace", "Hopper");
    const [first, second] = await events.wait(type, 2);
    expect(first).toMatchObject({
      event_id: changed.event_id,
      event_sequence: changed.event_sequence,
      payload: changed.payload,
    });
    expect(second.payload.changedFields).toEqual(["firstName", "lastName"]);
    expectNoSecrets([second], ["Grace", "Hopper"]);

    // The same names publish nothing, so the next event belongs to the change after them.
    await rename("Grace", "Hopper");
    await rename("Grace", "Murray");
    const third = (await events.wait(type, 3))[2];
    expect(third.payload.changedFields).toEqual(["lastName"]);
    expect(await events.executions("applicationUserUpdatedEvent")).toHaveLength(3);
    recordWorkflowExecution({ workflow: "iam.applicationUserUpdatedEvent", ok: true });
  },
);

zaytraTest(
  {
    sc: ["SC-ad11", "SC-ad13", "SC-ad15", "SC-ad16", "SC-c4wy"],
    workflow: "iam.applicationUserDelete",
    aspect: "idempotency",
    title: "a repeated deletion of an application user leaves one marker without private data",
  },
  async ({ request, endpoints }) => {
    const { business } = endpoints.databases;
    const realm = await applicationRealm(request, endpoints);
    const user = await signUp(realm);
    const events = await userEvents(endpoints.databases, realm, user.id);
    await events.wait("applicationUserCreated", 1);
    // Only the service that owns the application can delete its users.
    const linkedOwner = { linkedOwnerType: "e2e", linkedOwnerId: randomUUID() };
    await query(
      business,
      `INSERT INTO iam.service_linked_resource
         (id,organization_id,resource_kind,resource_id,linked_service,linked_owner_type,linked_owner_id)
       VALUES (gen_random_uuid(),$1,'application',$2,'apps',$3,$4)`,
      [
        events.organizationId,
        realm.applicationId,
        linkedOwner.linkedOwnerType,
        linkedOwner.linkedOwnerId,
      ],
    );
    const params = {
      applicationId: realm.applicationId,
      organizationId: events.organizationId,
      linkedOwner,
      userId: user.id,
      requestId: randomUUID(),
    };
    const remove = async (input: typeof params) => {
      const response = await request.post(`${endpoints.proxy}/__test/actions/call`, {
        data: {
          action: "iam.deleteServiceLinkedApplicationUser",
          params: input,
          callerService: "apps",
        },
      });
      expect(response.status(), await response.text()).toBe(200);
      return (await response.json()).result;
    };
    // The user of another application stays, although the service owns this one.
    const other = await signUp(await applicationRealm(request, endpoints));
    expect(await remove({ ...params, userId: other.id, requestId: randomUUID() })).toEqual({
      success: true,
      deleted: false,
    });
    expect(
      await query(business, "SELECT id FROM iam.auth_user WHERE id=$1", [other.id]),
    ).toHaveLength(1);

    const before = Date.now();
    const deleted = { success: true, deleted: true };
    expect(await Promise.all([remove(params), remove(params)])).toEqual([deleted, deleted]);
    const after = Date.now();
    expect(await query(business, "SELECT id FROM iam.auth_user WHERE id=$1", [user.id])).toEqual(
      [],
    );
    expect(await remove(params)).toEqual({ success: true, deleted: true });
    // Another request finds no user, so it is no deletion.
    expect(await remove({ ...params, requestId: randomUUID() })).toEqual({
      success: true,
      deleted: false,
    });

    const [marker] = await events.wait("applicationUserDeleted", 1);
    expect(marker).toMatchObject(events.envelope);
    expect(marker.payload).toEqual({ ...events.identity, deletedAt: expect.any(String) });
    const deletedAt = Date.parse(marker.payload.deletedAt);
    expect(deletedAt).toBeGreaterThanOrEqual(before);
    expect(deletedAt).toBeLessThanOrEqual(after);
    expectNoSecrets([marker], [user.email, user.password, user.sessionId]);

    // The repeats joined one execution. The later request had nothing to delete.
    expect(await events.executions("applicationUserDelete")).toHaveLength(2);
    expect(await events.read("applicationUserDeleted")).toHaveLength(1);
    // Every command of the service left one attempt with a result, and no private data.
    const evidence = await query(
      business,
      `SELECT c.outcome, e.security FROM audit.iam_security_changes c
       JOIN audit.platform_audit_entries e
         ON e.instance_id=c.instance_id AND e.action_id='iam:' || c.event_id
       WHERE c.organization_id=$1 AND c.action='application_user_privacy_delete'`,
      [events.organizationId],
    );
    expect(evidence.map(({ outcome }) => outcome)).toEqual(["committed", "committed", "committed"]);
    expectNoSecrets(evidence, [user.id, user.email, other.id]);
    recordWorkflowExecution({ workflow: "iam.applicationUserDelete", ok: true });
  },
);

zaytraTest(
  {
    sc: ["SC-m8qa", "SC-r7gx", "SC-e7hs"],
    workflows: [
      "iam.applicationUserCreatedEvent",
      "iam.applicationUserUpdatedEvent",
      "iam.applicationUserStatusChangedEvent",
    ],
    aspect: "validation",
    title: "a corrupted lifecycle fact or one of two realms fails before publication",
  },
  async ({ request, endpoints }) => {
    const realm = await applicationRealm(request, endpoints);
    const other = await applicationRealm(request, endpoints);
    const user = await signUp(realm);
    const events = await userEvents(endpoints.databases, realm, user.id);
    await events.wait("applicationUserCreated", 1);
    const [{ organization_id: otherOrganization }] = await query(
      endpoints.databases.business,
      "SELECT organization_id FROM iam.application WHERE id=$1",
      [other.applicationId],
    );
    const { organizationId, identity } = events;
    const at = new Date().toISOString();
    const own = { ...identity, organizationId };
    const update = { ...own, changedFields: ["email"], updatedAt: at };
    const change = { ...own, previousStatus: "active", status: "blocked", changedAt: at };
    // The user of one realm with the application, or the organization, of another one.
    const mixed = [
      { applicationId: other.applicationId, organizationId: otherOrganization },
      { applicationId: other.applicationId },
      { organizationId: otherOrganization },
    ];
    const refused: [string, (typeof own & Record<string, unknown>)[]][] = [
      ["applicationUserCreatedEvent", mixed.map((ids) => ({ ...own, ...ids }))],
      [
        "applicationUserUpdatedEvent",
        [
          { ...update, changedFields: [] },
          { ...update, changedFields: ["email", "password"] },
          { ...update, changedFields: ["email", "email"] },
          { ...update, updatedAt: undefined },
          { ...update, ...mixed[0] },
        ],
      ],
      [
        "applicationUserStatusChangedEvent",
        [
          { ...change, status: "active" },
          { ...change, status: "deleted" },
          { ...change, changedAt: undefined },
          { ...change, ...mixed[0] },
        ],
      ],
    ];
    const broker = brokerClient(request, endpoints);
    for (const [workflow, facts] of refused) {
      for (const params of facts) {
        const fact = lifecycleFact(workflow, params.organizationId, params);
        const { data, error } = await broker.start(fact);
        expect(error).toBeUndefined();
        const result = await broker.finish(data!.workflowId, fact);
        expect(result.error, `${workflow} ${JSON.stringify(params)}`).toBeTruthy();
        recordWorkflowExecution({
          workflow: fact.operation,
          ok: false,
          errorCode: result.error!.code,
        });
      }
    }
    expect(await events.read("applicationUserCreated")).toHaveLength(1);
    for (const type of ["Updated", "StatusChanged"]) {
      expect(await events.read(`applicationUser${type}`)).toEqual([]);
    }
  },
);
