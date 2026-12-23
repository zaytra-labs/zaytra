import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import {
  Action,
  FileUploadFromUrlJobStatus,
  OrganizationMemberOperationAction,
  OrganizationRoleOperationAction,
  UpdateMembersDocument,
} from "../../codegen/graphql.js";
import { blockedBy, brokerClient, type WorkflowStart } from "../../fixtures/broker.js";
import { connectDatabase, query } from "../../fixtures/database.js";
import { fileCommands, fileFields } from "../../fixtures/file-command.js";
import { graphqlResponse } from "../../fixtures/graphql.js";
import { fileId, image, mediaLibrary } from "../../fixtures/media.js";
import { membership } from "../../fixtures/membership.js";
import { platformUser } from "../../fixtures/session.js";
import { mediaStorage } from "../../fixtures/storage.js";
import { expect, recordWorkflowExecution, zaytraTest } from "../../fixtures/testing.js";

interface Broker {
  runtime: string;
  url: string;
  token: string;
}

/** Sends a workflow start past the shared client, which always sends a correct envelope. */
async function rawStart(
  request: APIRequestContext,
  { runtime, url, token }: Broker,
  { admin, ...workflow }: WorkflowStart,
  { credential = token, version = 1, timeout = 10_000 } = {},
) {
  const requestId = randomUUID();
  const deadline = Date.now() + timeout;
  const response = await request.post(`${url}/internal/broker/v1/workflows/start`, {
    headers: {
      ...(credential ? { authorization: `Bearer ${credential}` } : {}),
      "x-zaytra-runtime": runtime,
      "x-zaytra-request-id": requestId,
      "x-zaytra-deadline": String(deadline),
    },
    data: {
      version,
      requestId,
      deadline,
      payload: { instanceId: "e2e", ...workflow, adminContext: admin, requestId, deadline },
    },
  });
  return { status: response.status(), text: await response.text(), deadline };
}

zaytraTest(
  {
    sc: ["SC-l9c3", "SC-g4u8"],
    aspects: ["auth-unauthenticated", "validation"],
    title: "the broker refuses a client without a credential and an unknown protocol version",
  },
  async ({ request, endpoints }) => {
    const { library, update } = await fileCommands(request, endpoints);
    const [broker] = endpoints.brokers;
    const id = await library.external();
    const before = await library.rows(id);
    const command = update(id, fileFields({ altText: "Changed" }));

    for (const credential of ["", "forged"]) {
      const { status, text } = await rawStart(request, broker!, command, { credential });
      expect(status).toBe(401);
      expect(text).not.toContain("media");
      const manifest = await request.get(`${broker!.url}/internal/broker/v1/manifest`, {
        headers: { authorization: `Bearer ${credential}`, "x-zaytra-runtime": broker!.runtime },
      });
      expect(manifest.status()).toBe(401);
      expect(await manifest.text()).not.toContain("media");
    }
    // The public gateway has no broker route and refuses the call as any other unknown client.
    const published = await rawStart(request, { ...broker!, url: endpoints.gateway }, command);
    expect(published.status).toBe(401);
    expect(published.text).not.toContain("media");

    const incompatible = await rawStart(request, broker!, command, { version: 2 });
    expect(incompatible.status).toBe(400);
    expect(JSON.parse(incompatible.text)).toMatchObject({
      ok: false,
      error: { category: "protocol", code: "BROKER_PROTOCOL_ERROR", retryable: false },
    });
    expect(await library.rows(id)).toEqual(before);
    expect(await library.events(id, "fileUpdated")).toEqual([]);

    expect((await rawStart(request, broker!, command)).status).toBe(202);
    await expect.poll(async () => (await library.rows(id)).file.alt_text).toBe("Changed");
  },
);

zaytraTest(
  {
    sc: ["SC-q2h6", "SC-d4p5", "SC-y8m2"],
    workflow: "media.fileUpdate",
    aspects: ["happy-path", "idempotency"],
    title: "an accepted workflow outlives its start request and its result can be read again",
  },
  async ({ request, endpoints }) => {
    const { library, update, holdPublication, broker, workflow } = await fileCommands(
      request,
      endpoints,
    );
    const [endpoint] = endpoints.brokers;
    const id = await library.external();
    const command = update(id, fileFields({ altText: "Long" }));
    const gate = await connectDatabase(endpoints.databases.business);
    let workflowId: string;
    try {
      await holdPublication(gate, id);
      const accepted = await rawStart(request, endpoint!, command, { timeout: 2_000 });
      expect(accepted.status, accepted.text).toBe(202);
      const { data } = JSON.parse(accepted.text);
      expect(data).toEqual({ workflowId: expect.any(String), status: "started" });
      workflowId = data.workflowId;
      await blockedBy(endpoints.databases.business, gate);
      await expect.poll(() => Date.now(), { timeout: 5_000 }).toBeGreaterThan(accepted.deadline);
      expect(await broker.read(workflowId, command)).toMatchObject({
        status: 202,
        data: { pending: true },
      });
    } finally {
      await gate.end();
    }
    const finished = await broker.finish(workflowId, command);
    expect(finished).toMatchObject({
      status: 200,
      result: { file: { id: fileId(id) }, userErrors: [] },
    });
    recordWorkflowExecution({ workflow: command.operation, ok: true });
    const stored = await workflow(workflowId);
    expect(stored).toMatchObject({ status: "SUCCESS", queue_name: "aggregate_mutations" });
    // The API runtime has only accepted the command. The monolith has both roles in one runtime.
    const executor = endpoint!.runtime === "monolith" ? "monolith" : "background";
    expect(stored.executor_id.split(":")[0]).toBe(executor);

    // A reader that lost the first answer asks again with the same ID.
    expect(await broker.finish(workflowId, command)).toEqual(finished);
    expect(await workflow(workflowId)).toEqual(stored);
    expect(await library.events(id, "fileUpdated")).toHaveLength(1);
  },
);

zaytraTest(
  {
    sc: "SC-q7n4",
    surfaces: ["Mutation.fileUploadFromUrl", "Query.fileUploadFromUrlJob"],
    workflows: ["media.fileUploadFromUrl", "media.fileUploadFromUrlItem"],
    aspects: ["happy-path", "idempotency"],
    title: "a download that waits for its source blocks only its own repeat",
  },
  async ({ request, endpoints }) => {
    await mediaStorage();
    const library = await mediaLibrary(request, endpoints);
    await library.ready();
    const picture = await image("#336699");
    const downloads: string[] = [];
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    const source = createServer(async (incoming, response) => {
      downloads.push(incoming.url!);
      if (incoming.url === "/slow.png") {
        await released;
      }
      response.writeHead(200, { "content-type": "image/png" }).end(picture);
    });
    source.listen(0);
    await once(source, "listening");
    const origin = `http://localhost:${(source.address() as AddressInfo).port}`;
    try {
      const slow = await library.importUrls("slow", [`${origin}/slow.png`]);
      expect(slow.userErrors).toEqual([]);
      const { id } = slow.job!;
      await expect.poll(() => downloads, { timeout: 20_000 }).toEqual(["/slow.png"]);

      const fast = await library.imported("fast", [`${origin}/fast.png`]);
      expect(fast).toMatchObject({ succeededCount: 1, failedCount: 0 });
      const repeated = await library.importUrls("slow", [`${origin}/slow.png`]);
      expect(repeated).toMatchObject({ job: { id, finishedAt: null }, userErrors: [] });
      expect(downloads).toEqual(["/slow.png", "/fast.png"]);

      release();
      await expect
        .poll(async () => (await library.job(id))?.status, { timeout: 30_000 })
        .toBe(FileUploadFromUrlJobStatus.Completed);
      expect(await library.job(id)).toMatchObject({ succeededCount: 1, failedCount: 0 });
      expect(downloads).toEqual(["/slow.png", "/fast.png"]);
      for (const workflow of ["media.fileUploadFromUrl", "media.fileUploadFromUrlItem"]) {
        recordWorkflowExecution({ workflow, ok: true });
      }
    } finally {
      release();
      source.close();
      source.closeAllConnections();
    }
  },
);

zaytraTest(
  {
    sc: ["SC-9225", "SC-o9d5"],
    workflow: "media.fileUpdate",
    aspect: "validation",
    title: "an unknown operation and a broken rule leave the file and its history unchanged",
  },
  async ({ request, endpoints }) => {
    const { library, broker, update, workflow } = await fileCommands(request, endpoints);
    const id = await library.external();
    const before = await library.rows(id);
    const unchanged = async () => {
      expect(await library.rows(id)).toEqual(before);
      expect(await library.events(id, "fileUpdated")).toEqual([]);
      expect(await library.audits(id, "fileUpdated")).toEqual([]);
    };

    const unknown = update(id, { ...fileFields({ altText: "Unknown" }), type: "rotate" });
    const accepted = await broker.start(unknown);
    expect(accepted.status, JSON.stringify(accepted.error)).toBe(202);
    const { workflowId } = accepted.data!;
    const failed = await broker.finish(workflowId, unknown);
    expect(failed.status).not.toBe(200);
    expect(failed.result).toBeUndefined();
    recordWorkflowExecution({
      workflow: unknown.operation,
      ok: false,
      errorCode: failed.error!.code,
    });
    const stored = await workflow(workflowId);
    expect(stored.status).toBe("ERROR");
    expect(stored.error).toContain("Unsupported file operation");
    await unchanged();

    const { result } = await broker.run(
      update(id, fileFields({ altText: "Broken", mediaType: "EXTERNAL_VIDEO" })),
    );
    expect(result).toMatchObject({
      operationResults: [{ applied: false }],
      userErrors: [{ code: "INVALID_MEDIA_TYPE" }],
    });
    await unchanged();
  },
);

zaytraTest(
  {
    sc: "SC-a7a0",
    surface: "Mutation.organizationUpdate",
    aspects: ["validation", "error"],
    title: "dependent operations are applied together or not at all",
  },
  async ({ request, endpoints }) => {
    const { business } = endpoints.databases;
    const { owner, id, update, roster } = await membership(request, endpoints);
    const organization = decodeGlobalIdByType(id, GlobalIdEntity.Organization);
    const { displayName } = await roster();
    const name = "atomic-role";
    const roles = [
      {
        action: OrganizationRoleOperationAction.Create,
        create: {
          domain: "org",
          name,
          displayName: name,
          permissions: [{ resource: "org.profile", action: Action.Read }],
        },
      },
    ];
    const created = () =>
      query(business, "SELECT name FROM iam.role WHERE organization_id=$1 AND name=$2", [
        organization,
        name,
      ]);
    const unchanged = async () => {
      expect((await roster()).displayName).toBe(displayName);
      expect(await created()).toEqual([]);
    };

    // The owner cannot receive an ordinary role, so the check refuses the whole group.
    const refused = await update({
      fields: { displayName: "Refused" },
      roles,
      members: [
        {
          action: OrganizationMemberOperationAction.GrantAccess,
          grantAccess: { userId: owner.user.id, domain: "org", role: "member" },
        },
      ],
    });
    expect(refused.organization).toBeNull();
    expect(refused.userErrors).toHaveLength(1);
    expect(refused.operationResults.every(({ applied }) => !applied)).toBe(true);
    await unchanged();

    // The check accepts this group, and its second write fails in the database.
    await query(
      business,
      `CREATE FUNCTION iam.e2e_refuse_role() RETURNS trigger LANGUAGE plpgsql AS $$
       BEGIN
         IF NEW.organization_id::text = TG_ARGV[0] THEN RAISE EXCEPTION 'e2e role failure'; END IF;
         RETURN NEW;
       END $$`,
    );
    try {
      await query(
        business,
        `CREATE TRIGGER e2e_refuse_role BEFORE INSERT ON iam.role
         FOR EACH ROW EXECUTE FUNCTION iam.e2e_refuse_role('${organization}')`,
      );
      const { body } = await graphqlResponse(
        request,
        endpoints.gateway,
        UpdateMembersDocument,
        { id, operations: { fields: { displayName: "Rolled back" }, roles } },
        owner.headers,
      );
      expect(body?.data?.organizationUpdate).toBeFalsy();
      expect(body?.errors?.length).toBeGreaterThan(0);
      await unchanged();
    } finally {
      await query(business, "DROP FUNCTION iam.e2e_refuse_role CASCADE");
    }
    const applied = await update({ fields: { displayName: "Applied" }, roles });
    expect(applied.userErrors).toEqual([]);
    expect(applied.organization?.displayName).toBe("Applied");
    expect(await created()).toEqual([{ name }]);
  },
);

zaytraTest(
  {
    sc: ["SC-f4d8", "SC-y7k3"],
    surface: "Mutation.fileDelete",
    workflow: "iam.fileReferencesCleanup",
    aspects: ["happy-path", "idempotency"],
    title: "the first deletion of a file clears every avatar that uses it and no other avatar",
  },
  async ({ request, endpoints }) => {
    const { business } = endpoints.databases;
    const library = await mediaLibrary(request, endpoints);
    const removed = await library.external();
    const other = fileId(await library.external());
    const target = fileId(removed);
    const users: string[] = [];
    for (const file of [target, target, other]) {
      const { user } = await platformUser(request, endpoints);
      const userId = decodeGlobalIdByType(user.id, GlobalIdEntity.User);
      users.push(userId);
      const updated = await query(
        business,
        `UPDATE iam.platform_user SET avatar_file_id=$2, avatar_attachment_id=$3 WHERE id=$1
         RETURNING id`,
        [userId, file, randomUUID()],
      );
      expect(updated).toHaveLength(1);
    }
    const avatars = async () => {
      const rows = await query(
        business,
        "SELECT id, avatar_file_id FROM iam.platform_user WHERE id=ANY($1)",
        [users],
      );
      return users.map((id) => rows.find((row) => row.id === id).avatar_file_id);
    };
    expect(await avatars()).toEqual([target, target, other]);

    await library.trash(removed);
    await expect.poll(avatars, { timeout: 30_000 }).toEqual([null, null, other]);
    recordWorkflowExecution({ workflow: "iam.fileReferencesCleanup", ok: true });

    const events = brokerClient(request, endpoints);
    for (const eventType of ["fileDeleted", "fileHardDeleted"]) {
      const repeated = await events.call(
        `iam.${eventType}`,
        { event: { eventType, payload: { fileId: target, projectId: library.projectId } } },
        "events",
        { kind: "event", service: "media" },
      );
      expect(repeated).toMatchObject({ status: 200, result: { success: true } });
      expect(await avatars()).toEqual([null, null, other]);
    }
  },
);
