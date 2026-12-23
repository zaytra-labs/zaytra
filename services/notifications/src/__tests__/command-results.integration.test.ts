import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { NotificationDefinitionDeclaration } from "@zaytra/service-config";
import { BrokerTransportError } from "@zaytra/service-runtime";
import type { Notifications } from "@zaytra/broker-contracts";
import { commandResultSuite } from "../../../../scripts/testing/commandResults.js";
import { postgresTestUrl } from "../../../../scripts/testing/postgres.js";
import {
  RETENTION_LEASE_MS,
  RETENTION_PERIOD_MS,
  type MaterializationWorkflowResult,
} from "../workflows/types.js";
import {
  startNotificationsRuntime,
  until,
  type NotificationsRuntime,
  type TestProject,
} from "./support/notificationsRuntime.js";

commandResultSuite("notifications", "enqueue");

const HOUR_MS = 3_600_000;

const definition = (
  key: string,
  overrides: Partial<NotificationDefinitionDeclaration<string>> = {},
): NotificationDefinitionDeclaration<string> => ({
  key,
  title: key,
  audience: "USER",
  optional: false,
  channels: ["EMAIL"],
  variables: [{ path: "order.number", type: "STRING", required: true, description: "Number" }],
  templates: [
    {
      channel: "EMAIL",
      locale: "en",
      subject: "{{project.displayName}}: order {{order.number}}",
      body: "<p>{{project.displayName}} received order {{order.number}}</p>",
    },
  ],
  ...overrides,
});

const loginCode: NotificationDefinitionDeclaration<string> = {
  ...definition("iam.auth.login_code"),
  variables: [
    { path: "application.id", type: "STRING", required: true, description: "Application" },
    { path: "authentication.reference", type: "STRING", required: true, description: "Code" },
  ],
  templates: [
    {
      channel: "EMAIL",
      locale: "en",
      subject: "Code for {{project.displayName}}",
      body: "<p>{{project.displayName}}: {{authentication.reference}}</p>",
    },
  ],
  retention: { snapshotDays: 7, renderedContentHours: 1 },
};

const integration = postgresTestUrl ? describe : describe.skip;
integration("notification delivery on PostgreSQL and DBOS", () => {
  let runtime: NotificationsRuntime;
  beforeAll(async () => {
    runtime = await startNotificationsRuntime({
      iam: [loginCode],
      orders: [
        definition("orders.order.requested"),
        definition("orders.order.placed", { triggerEventType: "orderPlaced" }),
        definition("orders.invoice.issued", {
          triggerEventType: "orderPlaced",
          variables: [
            { path: "invoice.number", type: "STRING", required: true, description: "Number" },
          ],
          templates: [
            { channel: "EMAIL", locale: "en", subject: "Invoice", body: "{{invoice.number}}" },
          ],
        }),
        definition("orders.order.review", { audience: "STAFF" }),
      ],
    });
  }, 60_000);
  afterAll(async () => {
    await runtime?.close();
  }, 30_000);
  beforeEach(() => {
    jest.restoreAllMocks();
    runtime.sent.length = 0;
    runtime.lookups.length = 0;
    runtime.finished.length = 0;
    runtime.state.lookup = async () => {};
    runtime.state.provider = async () => ({ state: "ACCEPTED", providerCode: "mailer" }) as never;
  });

  const email = (address: string) => ({ email: address });
  const recipientsOf = () =>
    runtime.sent.map((input) => (input as Notifications.EmailDeliveryInput).to[0]!.email).sort();
  const accepted = (project: TestProject, count: number) =>
    until(
      () => runtime.deliveries(project.id),
      (rows) => rows.length === count && rows.every(({ status }) => status === "ACCEPTED"),
    );

  /** `enqueue` as the service that owns the definition calls it. */
  async function enqueue(
    project: Pick<TestProject, "id" | "organizationId">,
    request: Partial<Notifications.EnqueueNotificationParams> = {},
  ) {
    const key = request.key ?? "orders.order.requested";
    const { workflowId } = await runtime
      .producer(key.split(".")[0]!)
      .call<Notifications.EnqueueNotificationResult>("notifications.enqueue", {
        key,
        projectId: project.id,
        organizationId: project.organizationId,
        recipients: [email("buyer@example.com")],
        idempotencyKey: randomUUID(),
        data: { order: { number: "1001" } },
        ...request,
      });
    return workflowId;
  }

  /** The request IAM makes for a sign-in code by email. */
  function signInCode(expiresAt = Date.now() + HOUR_MS): Notifications.EnqueueNotificationParams {
    const reference = randomUUID();
    const applicationId = randomUUID();
    return {
      key: "iam.auth.login_code",
      recipients: [email("buyer@example.com")],
      locale: "en",
      idempotencyKey: reference,
      channels: ["EMAIL"],
      subject: { type: "applicationAuth", id: applicationId },
      data: { application: { id: applicationId }, authentication: { reference } },
      protectedContent: {
        reference,
        applicationId,
        realmId: randomUUID(),
        purpose: "email_otp",
        expiresAt: new Date(expiresAt).toISOString(),
      },
    } as unknown as Notifications.EnqueueNotificationParams;
  }

  it("SC-nd3a: a sign-in code email names the project that IAM did not pass", async () => {
    const project = runtime.project({ displayName: "Fjord Supplies" });
    runtime.project({ displayName: "Another project" });
    const request = signInCode();
    expect(JSON.stringify(request)).not.toContain("Fjord");
    await runtime.result(await enqueue(project, request));
    await accepted(project, 1);
    expect(runtime.sent).toHaveLength(1);
    expect(runtime.sent[0]).toMatchObject({
      subject: "Code for Fjord Supplies",
      html: `<p>Fjord Supplies: ${request.idempotencyKey}</p>`,
    });
  }, 30_000);

  it("SC-nd6a: an extra field of a sign-in code is refused before a workflow stores it", async () => {
    const project = runtime.project();
    const request = signInCode();
    const authentication = { reference: request.idempotencyKey, debug: "secret" };
    const refused = { ...request, data: { ...request.data, authentication } };
    await expect(enqueue(project, refused as never)).rejects.toThrow(
      "INVALID_PROTECTED_NOTIFICATION",
    );
    expect(runtime.lookups).toEqual([]);
    expect(await runtime.occurrences(project.id)).toBe(0);
    expect(runtime.sent).toEqual([]);
  });

  it("SC-nd6e: an extra field of another notification fails its workflow", async () => {
    const project = runtime.project();
    const workflowId = await enqueue(project, { data: { order: { number: "1001", debug: "x" } } });
    await expect(runtime.result(workflowId)).rejects.toThrow("NOTIFICATION_DATA_INVALID");
    expect(await runtime.occurrences(project.id)).toBe(0);
    expect(runtime.sent).toEqual([]);
  }, 30_000);

  it("SC-nd3c: an interrupted project lookup is retried until the project is known", async () => {
    const project = runtime.project();
    let failures = 0;
    runtime.state.lookup = async ({ notificationPurpose }) => {
      if (notificationPurpose === "continuation" && failures < 1) {
        failures++;
        throw new BrokerTransportError("connect ECONNREFUSED", {
          code: "BROKER_UNAVAILABLE",
          outcome: "not-applied",
        });
      }
    };
    const result = await runtime.result<MaterializationWorkflowResult>(await enqueue(project));
    expect(failures).toBe(1);
    expect(result.deliveryIds).toHaveLength(1);
    await accepted(project, 1);
  }, 30_000);

  it("SC-neq2: a real project with the ID of another organization gets nothing", async () => {
    const project = runtime.project();
    const foreign = { id: project.id, organizationId: runtime.project().organizationId };
    await expect(enqueue(foreign)).rejects.toThrow("NOTIFICATION_PROJECT_NOT_FOUND");
    const workflowId = await runtime.ingest(foreign, "orderPlaced", {
      recipients: [email("buyer@example.com")],
      data: { order: { number: "1001" } },
    });
    await expect(runtime.result(workflowId)).rejects.toThrow("NOTIFICATION_PROJECT_NOT_FOUND");
    expect(await runtime.occurrences(project.id)).toBe(0);
    expect(runtime.sent).toEqual([]);
  }, 30_000);

  it("SC-nig2: an old event of a closed project creates nothing, even when its slug is reused", async () => {
    const closed = runtime.project({ slug: "store" });
    closed.active = false;
    const reused = runtime.project({ slug: "store", organizationId: closed.organizationId });
    const workflowId = await runtime.ingest(closed, "orderPlaced", {
      recipients: [email("buyer@example.com")],
      data: { order: { number: "1001" } },
    });
    await expect(runtime.result(workflowId)).rejects.toThrow("NOTIFICATION_PROJECT_NOT_FOUND");
    expect(await runtime.occurrences(closed.id)).toBe(0);
    expect(await runtime.occurrences(reused.id)).toBe(0);
    expect(runtime.sent).toEqual([]);
  }, 30_000);

  it("SC-nd6b: data that fails one definition does not stop another of the same event", async () => {
    const project = runtime.project();
    const workflowId = await runtime.ingest(project, "orderPlaced", {
      recipients: [email("buyer@example.com")],
      data: { order: { number: "1001" } },
    });
    const result = await runtime.result<MaterializationWorkflowResult>(workflowId);
    expect(result.skipped).toEqual([{ key: "orders.invoice.issued", reason: "INVALID_DATA" }]);
    const rows = await accepted(project, 1);
    expect(rows[0]!.definition_key).toBe("orders.order.placed");
    expect(recipientsOf()).toEqual(["buyer@example.com"]);
  }, 30_000);

  it("SC-nd7b: a test of a staff notification goes only to the entered address", async () => {
    const project = runtime.project();
    const key = "orders.order.review";
    await runtime.inProject(project, async () => {
      for (const name of ["first", "second"]) {
        await runtime.kernel.repository.staff.upsert({
          name,
          email: `${name}@example.com`,
          locale: "en",
          timezone: "UTC",
          enabled: true,
          eventKeys: [key],
        });
      }
    });
    const { workflowId } =
      await runtime.notifications.call<Notifications.EnqueueNotificationResult>(
        "notifications.sendTest",
        {
          key,
          channel: "EMAIL",
          projectId: project.id,
          organizationId: project.organizationId,
          recipient: email("qa@example.com"),
          idempotencyKey: randomUUID(),
        },
      );
    await runtime.result(workflowId);
    await accepted(project, 1);
    expect(recipientsOf()).toEqual(["qa@example.com"]);

    // The same definition outside of a test goes to its staff.
    runtime.sent.length = 0;
    const other = await enqueue(project, { key, recipients: undefined });
    await runtime.result(other);
    await accepted(project, 3);
    expect(recipientsOf()).toEqual(["first@example.com", "second@example.com"]);
  }, 30_000);

  it("SC-nec9: a replay after a partial dispatch starts only the remaining deliveries", async () => {
    const project = runtime.project();
    const start = runtime.notifications.startWorkflow.bind(runtime.notifications);
    const starts: { deliveryId: string; workflowId?: string }[] = [];
    let interrupted = false;
    jest.spyOn(runtime.notifications, "startWorkflow").mockImplementation((async (
      workflow: string,
      input: { deliveryId: string },
      ...rest: [never, never]
    ) => {
      if (workflow !== "notifications.deliver") {
        return start(workflow, input, ...rest);
      }
      const attempt: (typeof starts)[number] = { deliveryId: input.deliveryId };
      starts.push(attempt);
      const started = await start(workflow, input, ...rest);
      attempt.workflowId = started.workflowId;
      if (starts.length === 2 && !interrupted) {
        // The second start is accepted, but the process stops before it learns that.
        interrupted = true;
        await new Promise(() => {});
      }
      return started;
    }) as never);
    const request = {
      idempotencyKey: randomUUID(),
      recipients: ["one", "two", "three"].map((name) => email(`${name}@example.com`)),
    };
    const workflowId = await enqueue(project, request);
    await until(
      () => interrupted,
      (value) => value,
    );
    // Only the receipts of the service are left: the history of the command is gone.
    await runtime.restart(async () => {
      for (const table of ["operation_outputs", "workflow_status"]) {
        await runtime.db.pool.query(`DELETE FROM dbos.${table} WHERE workflow_uuid = $1`, [
          workflowId,
        ]);
      }
    });
    expect(await enqueue(project, request)).toBe(workflowId);

    const result = await runtime.result<MaterializationWorkflowResult>(workflowId);
    const [first, second, third] = result.deliveryIds;
    expect(starts.map(({ deliveryId }) => deliveryId)).toEqual([first, second, second, third]);
    expect(starts[2]!.workflowId).toBe(starts[1]!.workflowId);
    await accepted(project, 3);
    expect(recipientsOf()).toEqual(["one@example.com", "three@example.com", "two@example.com"]);
  }, 60_000);

  it("SC-d9s3: content that expires before the retry is not sent again and is released", async () => {
    const project = runtime.project();
    runtime.state.provider = async () => {
      throw Object.assign(new Error("Try later"), {
        code: "SMTP_TEMPORARY",
        details: { kind: "TEMPORARY", safeToRetry: true },
      });
    };
    const request = signInCode(Date.now() + 4_500);
    await runtime.result(await enqueue(project, request));
    const [row] = await until(
      () => runtime.deliveries(project.id),
      (rows) => rows[0]?.status === "DEAD",
    );
    await until(
      () => runtime.finished.length,
      (count) => count > 0,
    );
    expect(runtime.sent).toHaveLength(1);
    expect(runtime.finished).toEqual([
      {
        reference: request.idempotencyKey,
        projectId: project.id,
        deliveryId: row!.id,
        delivered: false,
      },
    ]);
  }, 30_000);

  it("SC-nd4a: the rendered code is deleted after its hour, other content is kept", async () => {
    const project = runtime.project();
    await runtime.result(await enqueue(project, signInCode()));
    await runtime.result(await enqueue(project));
    await accepted(project, 2);
    const content = async () =>
      Object.fromEntries(
        (await runtime.deliveries(project.id)).map((row) => [
          row.definition_key,
          { rendered: row.rendered_content !== null, purged: row.pii_purged_at !== null },
        ]),
      );
    const kept = { rendered: true, purged: false };
    expect(await content()).toEqual({
      "iam.auth.login_code": kept,
      "orders.order.requested": kept,
    });
    await retention(Date.now() + 2 * HOUR_MS);
    expect(await content()).toEqual({
      "iam.auth.login_code": { rendered: false, purged: false },
      "orders.order.requested": kept,
    });
  }, 30_000);

  /** One scheduler tick; returns the claimed bucket after its workflow has finished. */
  async function retention(now: number) {
    const run = await runtime.notifications.startScheduledWorkflow(
      "notifications.retentionGlobal",
      {
        periodMs: RETENTION_PERIOD_MS,
        leaseMs: RETENTION_LEASE_MS,
        now,
        input: (started) => ({ run: started }),
      },
    );
    if (run) {
      await until(
        async () =>
          (
            await runtime.db.pool.query(
              "SELECT state FROM workflow_runtime.scheduled_task_run WHERE bucket = $1",
              [run.bucket],
            )
          ).rows[0]?.state as string,
        (state) => state === "DONE",
      );
    }
    return run;
  }

  it("SC-nd4b: a finished cleanup period does not run again without its history", async () => {
    const at = (time: string) => Date.parse(`2031-01-01T${time}:00.000Z`);
    const cleanup = jest.spyOn(runtime.kernel.repository.privacy, "runRetentionCleanup");
    expect(await retention(at("12:01"))).toMatchObject({ attempt: 1 });
    expect(cleanup).toHaveBeenCalledTimes(1);

    const { rowCount } = await runtime.db.pool.query(
      `DELETE FROM dbos.workflow_status WHERE attributes->>'zaytraOperation' = $1`,
      ["notifications.retentionGlobal"],
    );
    expect(rowCount).toBeGreaterThan(0);
    expect(await retention(at("12:14"))).toBeNull();
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(await retention(at("12:16"))).toMatchObject({ attempt: 1 });
    expect(cleanup).toHaveBeenCalledTimes(2);
  }, 30_000);
});
