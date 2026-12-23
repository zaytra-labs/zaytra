import { randomUUID } from "node:crypto";
import { blockedBy } from "../../../../fixtures/broker.js";
import {
  fields,
  mediaSettings,
  rule,
  setDefault,
  viewedSettings,
  WINDOW,
  type OperationResult,
  type UserError,
} from "../../../../fixtures/cdn.js";
import { connectDatabase, query, workflowHistory } from "../../../../fixtures/database.js";
import { expect, recordWorkflowExecution, zaytraTest } from "../../../../fixtures/testing.js";

const workflow = "media.cdnConfigurationUpdate";

interface Updated {
  configuration: { id: string } | null;
  operationResults: OperationResult[];
  userErrors: UserError[];
}

zaytraTest(
  {
    sc: ["SC-cu1b", "SC-cu4f", "SC-cu6s", "SC-cu7q"],
    workflow,
    aspects: ["happy-path", "tenant-isolation"],
    title: "fields, a new rule and the default are applied in the order of the batch",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const outsider = await mediaSettings(request, endpoints);
    const previous = await media.configuration({ isDefault: true });
    const id = await media.configuration({ enabled: false });
    const foreign = await outsider.configuration({ isDefault: true });
    const foreignRow = await outsider.row("cdn_configurations", foreign);

    const name = `rule-${randomUUID()}`;
    const conditions = { mediaTypes: ["IMAGE"] };
    const result = await media.update(id, [
      fields({ pathPrefix: "/v2/" }),
      rule("Create", { name, conditions }),
      setDefault(),
    ]);
    expect(result.userErrors).toEqual([]);
    expect(result.configuration).toEqual({ id });
    expect(result.operationResults).toMatchObject([
      { type: "fields", applied: true, errors: [] },
      { type: "routingRule", applied: true, errors: [] },
      { type: "lifecycle", applied: true, errors: [] },
    ]);
    const created = result.operationResults[1]!;
    const defaults = { priority: 0, enabled: true, conditions, transformOverrides: {} };
    expect(created.routingRule).toMatchObject({
      id: created.entityId,
      cdnConfigurationId: id,
      name,
      ...defaults,
    });
    const target = await media.row("cdn_configurations", id);
    expect(await media.row("cdn_routing_rules", created.entityId!)).toMatchObject({
      cdn_configuration_id: id,
      asset_group_id: target.asset_group_id,
      name,
      priority: 0,
      enabled: true,
      conditions,
      transform_overrides: {},
    });
    expect(target).toMatchObject({ path_prefix: "v2", is_default: true, enabled: true });
    expect(await media.row("cdn_configurations", previous)).toMatchObject({
      is_default: false,
      enabled: true,
    });
    expect(await outsider.row("cdn_configurations", foreign)).toEqual(foreignRow);

    // Every position is its own transaction, a fact of its own and the next application number.
    const applications = (await media.audits("cdnConfigurationUpdated")).flatMap(
      (audit): { positions: number[]; applicationSequence: string }[] => audit.applications,
    );
    expect(applications.map(({ positions }) => positions)).toEqual([[0], [1], [2]]);
    const order = applications.map(({ applicationSequence }) => Number(applicationSequence));
    expect(order).toEqual([...new Set(order)].sort((a, b) => a - b));
    const [event] = await media.events("cdnConfigurationUpdated");
    expect(event.payload.changedOperationTypes).toEqual(["fields", "routingRule", "lifecycle"]);
  },
);

zaytraTest(
  {
    sc: ["SC-cu1c", "SC-cu3p"],
    workflow,
    aspects: ["tenant-isolation", "auth-forbidden"],
    title: "a foreign configuration looks like a missing one, and a viewer cannot update",
  },
  async ({ request, endpoints }) => {
    const { settings: media, viewed } = await viewedSettings(request, endpoints);
    const outsider = await mediaSettings(request, endpoints);
    const id = await media.configuration();
    const before = await media.row("cdn_configurations", id);
    const operations = [fields({ name: "taken over" }), setDefault()];
    const foreign = await outsider.update(id, operations);
    expect(foreign).toMatchObject({
      configuration: null,
      operationResults: [],
      userErrors: [{ code: "NOT_FOUND", field: ["cdnConfigurationId"] }],
    });
    expect(await outsider.update(randomUUID(), operations)).toEqual(foreign);
    const denied = await viewed.broker.start(viewed.commands.update(id, operations));
    expect(denied.status, JSON.stringify(denied)).toBe(403);
    recordWorkflowExecution({ workflow, ok: false, errorCode: denied.error!.code });
    expect(await media.row("cdn_configurations", id)).toEqual(before);
    expect(await media.events("cdnConfigurationUpdated")).toEqual([]);
    expect(await outsider.events("cdnConfigurationUpdated")).toEqual([]);
  },
);

zaytraTest(
  {
    sc: ["SC-cu2w", "SC-cu2x"],
    workflow,
    aspect: "validation",
    title: "an empty batch and a malformed operation change nothing",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const id = await media.configuration();
    const ruleId = await media.routingRule(id);
    const published = (await media.events("cdnConfigurationUpdated")).length;
    const before = [
      await media.row("cdn_configurations", id),
      await media.row("cdn_routing_rules", ruleId),
    ];
    expect(await media.update(id, [])).toMatchObject({
      configuration: { id },
      operationResults: [],
      userErrors: [{ code: "EMPTY_OPERATIONS", field: ["operations"] }],
    });
    const prefix = ["operations", "routingRules", "0"];
    for (const [operation, field] of [
      [rule("Update", { priority: 5 }), [...prefix, "routingRuleId"]],
      [rule("Delete", {}), [...prefix, "routingRuleId"]],
      [rule("Update", {}, ruleId), prefix],
      [fields({}), ["operations", "fields"]],
    ] as const) {
      const result = await media.update(id, [setDefault(), operation]);
      expect(result.operationResults).toMatchObject([
        { applied: false, errors: [{ code: "PREVALIDATION_FAILED" }] },
        { applied: false, errors: [{ code: "INVALID_OPERATION", field }] },
      ]);
    }
    expect([
      await media.row("cdn_configurations", id),
      await media.row("cdn_routing_rules", ruleId),
    ]).toEqual(before);
    expect(await media.events("cdnConfigurationUpdated")).toHaveLength(published);
  },
);

zaytraTest(
  {
    sc: ["SC-cu0j", "SC-cu0k"],
    workflow,
    aspects: ["happy-path", "validation"],
    title: "rule conditions are stored in canonical form, and an invalid rule changes nothing",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const id = await media.configuration();
    const name = `rule-${randomUUID()}`;
    const ruleId = await media.routingRule(id, {
      name: ` ${name} `,
      conditions: {
        mediaTypes: ["image"],
        mimeTypes: ["Image/*"],
        extensions: [".JPG", "png"],
        countries: ["ua"],
        minSizeBytes: 0,
      },
      transformOverrides: { maxWidth: 100, fit: "COVER" },
    });
    const stored = await media.row("cdn_routing_rules", ruleId);
    expect(stored).toMatchObject({
      name,
      conditions: {
        mediaTypes: ["IMAGE"],
        mimeTypes: ["image/*"],
        extensions: ["jpg", "png"],
        countries: ["UA"],
        minSizeBytes: 0,
      },
      transform_overrides: { maxWidth: 100, fit: "COVER" },
    });

    const other = await media.routingRule(id);
    const refused: [Record<string, unknown>, string, string][] = [
      ...[
        { cities: ["Kyiv"] },
        { countries: "UA" },
        { countries: ["UKR"] },
        { countries: ["UA", "ua"] },
        { minSizeBytes: 2, maxSizeBytes: 1 },
      ].map((conditions): [Record<string, unknown>, string, string] => [
        { conditions },
        "INVALID_ROUTING_CONDITIONS",
        "conditions",
      ]),
      ...[{ token: "secret" }, { fit: "STRETCH" }, { quality: 101 }].map(
        (transformOverrides): [Record<string, unknown>, string, string] => [
          { transformOverrides },
          "INVALID_TRANSFORM_OVERRIDES",
          "transformOverrides",
        ],
      ),
      [{ priority: -1 }, "INVALID_INPUT", "priority"],
      [{ cdnConfigurationId: randomUUID() }, "INVALID_INPUT", "cdnConfigurationId"],
      [{ name: (await media.row("cdn_routing_rules", other)).name }, "ALREADY_EXISTS", "name"],
    ];
    const result = await media.update(id, [
      ...refused.map(([params], index) => rule("Update", params, ruleId, index)),
      fields({ pathPrefix: "v2" }),
    ]);
    expect(
      result.operationResults.map(({ applied, errors }) => ({ applied, errors })),
    ).toMatchObject([
      ...refused.map(([, code, field], index) => ({
        applied: false,
        errors: [{ code, field: ["operations", "routingRules", String(index), field] }],
      })),
      { applied: true, errors: [] },
    ]);
    expect(await media.row("cdn_routing_rules", ruleId)).toEqual(stored);
    expect((await media.row("cdn_configurations", id)).path_prefix).toBe("v2");
  },
);

zaytraTest(
  {
    sc: "SC-cu0q",
    workflow,
    aspect: "happy-path",
    title: "a disabled default leaves the project without a default",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const id = await media.configuration({ isDefault: true });
    const neighbour = await media.configuration();
    const state = async () => [
      await media.row("cdn_configurations", id),
      await media.row("cdn_configurations", neighbour),
    ];
    expect((await media.update(id, [fields({ enabled: false })])).userErrors).toEqual([]);
    expect(await state()).toMatchObject([
      { enabled: false, is_default: false },
      { enabled: true, is_default: false },
    ]);
    expect((await media.update(id, [fields({ enabled: true })])).userErrors).toEqual([]);
    expect(await state()).toMatchObject([
      { enabled: true, is_default: false },
      { enabled: true, is_default: false },
    ]);
  },
);

zaytraTest(
  {
    sc: "SC-cu2y",
    workflow,
    aspect: "error",
    title: "an unknown operation type fails the workflow without a write",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const id = await media.configuration();
    const before = await media.row("cdn_configurations", id);
    const command = media.commands.update(id, [
      { type: "purge", params: {}, meta: { fieldPrefix: ["operations", "purge"] } },
    ]);
    const accepted = await media.broker.start(command);
    expect(accepted.status, JSON.stringify(accepted.error)).toBe(202);
    const { workflowId } = accepted.data!;
    const failed = await media.broker.finish(workflowId, command);
    expect(failed.result).toBeUndefined();
    expect(failed.error).toBeDefined();
    recordWorkflowExecution({ workflow, ok: false, errorCode: failed.error!.code });
    const [stored] = await query(
      endpoints.databases.zaytra_dbos,
      `SELECT status, error FROM ${workflowHistory} w WHERE workflow_uuid=$1`,
      [workflowId],
    );
    expect(stored.status).toBe("ERROR");
    expect(stored.error).toContain("Unsupported CDN configuration operation");
    expect(await media.row("cdn_configurations", id)).toEqual(before);
    expect(await media.events("cdnConfigurationUpdated")).toEqual([]);
  },
);

zaytraTest(
  {
    sc: "SC-cu3q",
    workflow,
    aspect: "validation",
    title: "a rule of another configuration blocks the whole batch",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const id = await media.configuration();
    const other = await media.configuration();
    const ruleId = await media.routingRule(other);
    const published = (await media.events("cdnConfigurationUpdated")).length;
    const configurations = await media.configurations();
    const foreignRule = await media.row("cdn_routing_rules", ruleId);
    const result = await media.update(id, [
      fields({ pathPrefix: "v2" }),
      rule("Update", { enabled: false }, ruleId),
      setDefault(),
    ]);
    expect(result.configuration).toEqual({ id });
    expect(result.operationResults).toMatchObject([
      { type: "fields", applied: false, errors: [{ code: "PREVALIDATION_FAILED" }] },
      {
        type: "routingRule",
        applied: false,
        errors: [
          { code: "NOT_FOUND", field: ["operations", "routingRules", "0", "routingRuleId"] },
        ],
      },
      { type: "lifecycle", applied: false, errors: [{ code: "PREVALIDATION_FAILED" }] },
    ]);
    expect(await media.configurations()).toEqual(configurations);
    expect(await media.row("cdn_routing_rules", ruleId)).toEqual(foreignRule);
    expect(await media.events("cdnConfigurationUpdated")).toHaveLength(published);
  },
);

zaytraTest(
  {
    sc: ["SC-cu4g", "SC-cu8n", "SC-cu0n"],
    workflow,
    aspects: ["error", "idempotency"],
    title: "a rule that disappeared fails only its position, and a retry repeats the answer",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const id = await media.configuration();
    const ruleId = await media.routingRule(id);
    const published = (await media.events("cdnConfigurationUpdated")).length;
    const at = Date.now();
    const command = () =>
      media.commands.update(
        id,
        [
          rule("Delete", {}, ruleId),
          rule("Update", { priority: 5 }, ruleId, 1),
          fields({ pathPrefix: "v2" }),
        ],
        { at },
      );
    const first = await media.run<Updated>(command());
    expect(first.result.configuration).toEqual({ id });
    expect(first.result.operationResults).toMatchObject([
      { type: "routingRule", applied: true, entityId: ruleId, errors: [] },
      {
        type: "routingRule",
        applied: false,
        errors: [{ code: "NOT_FOUND", field: ["operations", "routingRules", "1"] }],
      },
      { type: "fields", applied: true, errors: [] },
    ]);
    expect(first.result.userErrors).toEqual(first.result.operationResults[1]!.errors);
    expect(await media.row("cdn_routing_rules", ruleId)).toBeUndefined();
    const written = await media.row("cdn_configurations", id);
    expect(written.path_prefix).toBe("v2");

    expect(await media.run<Updated>(command())).toEqual(first);
    expect(await media.row("cdn_configurations", id)).toEqual(written);
    const events = (await media.events("cdnConfigurationUpdated")).slice(published);
    expect(events).toHaveLength(1);
    expect(events[0].payload).toEqual({
      cdnConfigurationId: id,
      projectId: media.projectId,
      changedOperationTypes: ["routingRule", "fields"],
    });

    // The same operations after the window are a new command on the current state.
    await media.db("UPDATE media.cdn_configurations SET path_prefix='edited' WHERE id=$1", [id]);
    const later = await media.run<Updated>(
      media.commands.update(id, [fields({ pathPrefix: "v2" })], { at: at + WINDOW }),
    );
    expect(later.workflowId).not.toBe(first.workflowId);
    expect((await media.row("cdn_configurations", id)).path_prefix).toBe("v2");
  },
);

zaytraTest(
  {
    sc: ["SC-cu4h", "SC-cuc9"],
    workflow,
    aspects: ["error", "recovery"],
    title: "a database failure keeps the committed position, and a retry applies only the rest",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const id = await media.configuration();
    const ruleId = await media.routingRule(id);
    const published = (await media.events("cdnConfigurationUpdated")).length;
    const before = await media.row("cdn_routing_rules", ruleId);
    const at = Date.now();
    const command = () =>
      media.commands.update(
        id,
        [fields({ pathPrefix: "v2" }), rule("Update", { priority: 5 }, ruleId)],
        { at, onFailed: "restart" },
      );
    const gate = await connectDatabase(endpoints.databases.business);
    let failedId: string;
    try {
      await gate.query("BEGIN");
      await gate.query("SELECT 1 FROM media.cdn_routing_rules WHERE id=$1 FOR UPDATE", [ruleId]);
      const accepted = await media.broker.start(command());
      expect(accepted.status, JSON.stringify(accepted.error)).toBe(202);
      failedId = accepted.data!.workflowId;
      const writer = await blockedBy(endpoints.databases.business, gate);
      await media.db("SELECT pg_cancel_backend($1)", [writer]);
      const failed = await media.broker.finish(failedId, command());
      expect(failed.status, JSON.stringify(failed)).toBeGreaterThanOrEqual(500);
      expect(failed.result).toBeUndefined();
      recordWorkflowExecution({ workflow, ok: false, errorCode: failed.error!.code });
    } finally {
      await gate.end();
    }
    expect((await media.row("cdn_configurations", id)).path_prefix).toBe("v2");
    expect(await media.row("cdn_routing_rules", ruleId)).toEqual(before);
    expect(await media.events("cdnConfigurationUpdated")).toHaveLength(published);

    // Another writer changes the committed position. Applying it again would undo this change.
    await media.db("UPDATE media.cdn_configurations SET path_prefix='edited' WHERE id=$1", [id]);
    const { workflowId, result } = await media.run<Updated>(command());
    expect(workflowId).not.toBe(failedId);
    expect(result.userErrors).toEqual([]);
    expect(result.operationResults.map(({ applied }) => applied)).toEqual([true, true]);
    expect((await media.row("cdn_configurations", id)).path_prefix).toBe("edited");
    expect((await media.row("cdn_routing_rules", ruleId)).priority).toBe(5);
    const events = (await media.events("cdnConfigurationUpdated")).slice(published);
    expect(events.map(({ payload }) => payload.changedOperationTypes)).toEqual([
      ["fields", "routingRule"],
    ]);
  },
);

zaytraTest(
  {
    sc: "SC-cu5u",
    workflow,
    aspect: "happy-path",
    title: "a change of the path prefix keeps the other fields and audits only its path",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const id = await media.configuration({
      signingMode: "hmac-v1",
      secretRef: "vault://media/signing",
      providerConfig: { zone: "eu" },
      transformConfig: { defaultQuality: 70 },
    });
    const { path_prefix: _, updated_at: __, ...kept } = await media.row("cdn_configurations", id);
    const result = await media.update(id, [fields({ pathPrefix: " /assets/v2/ " })]);
    expect(result.userErrors).toEqual([]);
    expect(result.operationResults).toMatchObject([{ type: "fields", applied: true }]);
    expect(await media.row("cdn_configurations", id)).toMatchObject({
      ...kept,
      path_prefix: "assets/v2",
    });
    const audits = await media.audits("cdnConfigurationUpdated");
    expect(audits).toHaveLength(1);
    expect(audits[0].operations).toMatchObject([
      { position: 0, type: "fields", action: "UPDATE", changes: [{ path: "fields.pathPrefix" }] },
    ]);
  },
);

zaytraTest(
  {
    sc: ["SC-cu5w", "SC-cu5x", "SC-cu9f"],
    workflow,
    aspect: "validation",
    title: "unsafe fields are refused, and a batch without applied positions publishes nothing",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const id = await media.configuration({
      urlTemplate: "https://cdn.example/{pathPrefix}{objectPath}?{query}",
    });
    const taken = await media.configuration();
    const { name } = await media.row("cdn_configurations", taken);
    const before = await media.row("cdn_configurations", id);
    const result = await media.update(id, [
      fields({ name }),
      fields({ signingMode: "hmac-v1" }),
      fields({ urlTemplate: "https://other.example/{objectPath}" }),
    ]);
    const errors = [
      { code: "ALREADY_EXISTS", field: ["operations", "fields", "name"] },
      { code: "SECRET_REF_REQUIRED", field: ["operations", "fields", "secretRef"] },
      { code: "INVALID_URL_TEMPLATE", field: ["operations", "fields", "urlTemplate"] },
    ];
    expect(result).toMatchObject({
      configuration: { id },
      operationResults: errors.map((error) => ({
        type: "fields",
        applied: false,
        errors: [error],
      })),
      userErrors: errors,
    });
    expect(await media.row("cdn_configurations", id)).toEqual(before);
    expect(await media.events("cdnConfigurationUpdated")).toEqual([]);
  },
);

zaytraTest(
  {
    sc: "SC-cu6t",
    workflow,
    aspect: "error",
    title: "a target deleted before its assignment leaves the previous default in place",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const previous = await media.configuration({ isDefault: true });
    const id = await media.configuration();
    const ruleId = await media.routingRule(id);
    const published = (await media.events("cdnConfigurationUpdated")).length;
    const before = await media.row("cdn_configurations", previous);
    const command = media.commands.update(id, [
      rule("Update", { priority: 5 }, ruleId),
      setDefault(),
    ]);
    const gate = await connectDatabase(endpoints.databases.business);
    try {
      // The first position waits for its rule, so the batch has already passed the common check.
      await gate.query("BEGIN");
      await gate.query("SELECT 1 FROM media.cdn_routing_rules WHERE id=$1 FOR UPDATE", [ruleId]);
      const accepted = await media.broker.start(command);
      expect(accepted.status, JSON.stringify(accepted.error)).toBe(202);
      await blockedBy(endpoints.databases.business, gate);
      await gate.query("DELETE FROM media.cdn_configurations WHERE id=$1", [id]);
      await gate.query("COMMIT");
      const { result } = await media.broker.finish<Updated>(accepted.data!.workflowId, command);
      expect(result!.operationResults[1]).toMatchObject({
        type: "lifecycle",
        applied: false,
        errors: [{ code: "NOT_FOUND" }],
      });
    } finally {
      await gate.end();
    }
    expect(await media.configurations()).toEqual([before]);
    expect(await media.events("cdnConfigurationUpdated")).toHaveLength(published);
  },
);

zaytraTest(
  {
    sc: "SC-cu7s",
    workflow,
    aspect: "happy-path",
    title: "null clears the conditions and the overrides of a rule and nothing else",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const id = await media.configuration();
    const ruleId = await media.routingRule(id, {
      priority: 3,
      conditions: { mediaTypes: ["IMAGE"] },
      transformOverrides: { maxWidth: 100 },
    });
    const { updated_at: _, ...before } = await media.row("cdn_routing_rules", ruleId);
    expect(before).toMatchObject({
      conditions: { mediaTypes: ["IMAGE"] },
      transform_overrides: { maxWidth: 100 },
    });
    const result = await media.update(id, [
      rule("Update", { conditions: null, transformOverrides: null }, ruleId),
    ]);
    expect(result.userErrors).toEqual([]);
    const { updated_at: __, ...after } = await media.row("cdn_routing_rules", ruleId);
    expect(after).toEqual({ ...before, conditions: {}, transform_overrides: {} });
  },
);

zaytraTest(
  {
    sc: "SC-cu7t",
    workflow,
    aspect: "error",
    title: "a rule deleted by another writer after the check is not reported as deleted",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const id = await media.configuration();
    const ruleId = await media.routingRule(id);
    const kept = await media.routingRule(id);
    const keptRow = await media.row("cdn_routing_rules", kept);
    const command = media.commands.update(id, [
      fields({ pathPrefix: "v2" }),
      rule("Delete", {}, ruleId),
    ]);
    const gate = await connectDatabase(endpoints.databases.business);
    try {
      await gate.query("BEGIN");
      await gate.query("SELECT 1 FROM media.cdn_configurations WHERE id=$1 FOR UPDATE", [id]);
      const accepted = await media.broker.start(command);
      expect(accepted.status, JSON.stringify(accepted.error)).toBe(202);
      await blockedBy(endpoints.databases.business, gate);
      await gate.query("DELETE FROM media.cdn_routing_rules WHERE id=$1", [ruleId]);
      await gate.query("COMMIT");
      const { result } = await media.broker.finish<Updated>(accepted.data!.workflowId, command);
      expect(result!.operationResults).toMatchObject([
        { type: "fields", applied: true },
        { type: "routingRule", applied: false, errors: [{ code: "NOT_FOUND" }] },
      ]);
      expect(result!.operationResults[1]!.entityId).toBeUndefined();
    } finally {
      await gate.end();
    }
    expect(await media.row("cdn_routing_rules", kept)).toEqual(keptRow);
    const events = await media.events("cdnConfigurationUpdated");
    expect(events.at(-1)!.payload.changedOperationTypes).toEqual(["fields"]);
  },
);
