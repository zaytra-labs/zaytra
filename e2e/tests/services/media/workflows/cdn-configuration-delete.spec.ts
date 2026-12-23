import { connectDatabase } from "../../../../fixtures/database.js";
import { blockedBy, holdLock } from "../../../../fixtures/broker.js";
import {
  fields,
  mediaSettings,
  viewedSettings,
  WINDOW,
  type UserError,
} from "../../../../fixtures/cdn.js";
import { mediaLibrary } from "../../../../fixtures/media.js";
import { session } from "../../../../fixtures/session.js";
import { mediaStorage } from "../../../../fixtures/storage.js";
import { expect, recordWorkflowExecution, zaytraTest } from "../../../../fixtures/testing.js";

const workflow = "media.cdnConfigurationDelete";
const missing = { deletedConfigurationId: null, userErrors: [{ code: "NOT_FOUND" }] };

interface Deleted {
  deletedConfigurationId: string | null;
  userErrors: UserError[];
}

zaytraTest(
  {
    sc: ["SC-cd1b", "SC-cd1c", "SC-cd2w", "SC-cd2x"],
    workflow,
    aspects: ["happy-path", "tenant-isolation", "auth-forbidden"],
    title: "only the owning project deletes a configuration, and only once",
  },
  async ({ request, endpoints }) => {
    const { settings: media, viewed } = await viewedSettings(request, endpoints);
    const outsider = await mediaSettings(request, endpoints);
    const id = await media.configuration();
    const kept = await media.configuration();
    const ruleId = await media.routingRule(kept);
    const foreign = await outsider.configuration();
    const before = await media.configurations();

    const refused = await outsider.remove(id);
    expect(refused).toMatchObject(missing);
    const stored = await media.row("cdn_configurations", id);
    // The refusal is the same as for an ID that never existed.
    expect(JSON.stringify(refused)).not.toContain(stored.name);
    expect(await media.remove(ruleId)).toMatchObject(missing);
    expect(await media.row("cdn_routing_rules", ruleId)).toBeDefined();
    const denied = await viewed.broker.start(viewed.commands.remove(id));
    expect(denied.status, JSON.stringify(denied)).toBe(403);
    recordWorkflowExecution({ workflow, ok: false, errorCode: denied.error!.code });
    expect(await media.configurations()).toEqual(before);
    expect(await media.events("cdnConfigurationDeleted")).toEqual([]);

    expect(await media.remove(id)).toEqual({ deletedConfigurationId: id, userErrors: [] });
    expect((await media.configurations()).map((row) => row.id)).toEqual([kept]);
    expect((await outsider.configurations()).map((row) => row.id)).toEqual([foreign]);
    expect(await media.remove(id)).toMatchObject(missing);
    expect(await media.events("cdnConfigurationDeleted")).toHaveLength(1);
    expect(await outsider.events("cdnConfigurationDeleted")).toEqual([]);
  },
);

zaytraTest(
  {
    sc: "SC-cd3p",
    workflow,
    aspect: "happy-path",
    title: "a deletion takes the rules of the configuration and keeps the neighbouring ones",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const target = await media.configuration();
    const neighbour = await media.configuration();
    const removed = [
      await media.routingRule(target),
      await media.routingRule(target, { enabled: false }),
    ];
    const kept = await media.routingRule(neighbour, { priority: 7 });
    const rules = () =>
      media.db("SELECT * FROM media.cdn_routing_rules WHERE id = ANY($1)", [[...removed, kept]]);
    const before = await rules();
    expect(before).toHaveLength(3);
    expect((await media.remove(target)).userErrors).toEqual([]);
    expect(await media.row("cdn_configurations", target)).toBeUndefined();
    expect(await rules()).toEqual(before.filter((rule) => rule.id === kept));
  },
);

zaytraTest(
  {
    sc: ["SC-cd3q", "SC-cd7n"],
    workflow,
    surface: "Query.file",
    aspect: "happy-path",
    title: "delivery falls back to the origin before the deletion event is published",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const media = await mediaSettings(request, endpoints, owner);
    const library = await mediaLibrary(request, endpoints, owner);
    const s3 = await mediaStorage();
    const file = await library.upload("#993366");
    const gate = await connectDatabase(endpoints.databases.business);
    try {
      const enabled = await media.configuration({ baseUrl: "https://second.example" });
      const target = await media.configuration({ isDefault: true });
      expect(new URL((await media.deliver(file.id)).url).origin).toBe("https://cdn.example");

      // Publications about the configuration wait for this lock, the deletion itself does not.
      await holdLock(
        gate,
        JSON.stringify([
          "domain_events_sequence:v1",
          "organization",
          media.organizationId,
          "CdnConfiguration",
          target,
        ]),
      );
      const command = media.commands.remove(target);
      const accepted = await media.broker.start(command);
      expect(accepted.status, JSON.stringify(accepted.error)).toBe(202);
      await blockedBy(endpoints.databases.business, gate);
      expect(await media.events("cdnConfigurationDeleted")).toEqual([]);
      const unpublished = await media.deliver(file.id);
      expect(unpublished.url).toBe(unpublished.originUrl);

      await gate.query("ROLLBACK");
      const { result } = await media.broker.finish<Deleted>(accepted.data!.workflowId, command);
      expect(result).toEqual({ deletedConfigurationId: target, userErrors: [] });
      recordWorkflowExecution({ workflow: command.operation, ok: true });
      expect(await media.events("cdnConfigurationDeleted")).toHaveLength(1);
      // Nothing is promoted: the other enabled configuration waits for an explicit assignment.
      expect(await media.row("cdn_configurations", enabled)).toMatchObject({
        enabled: true,
        is_default: false,
      });
      const after = await media.deliver(file.id);
      expect(after.url).toBe(after.originUrl);
    } finally {
      await gate.end();
      await s3.removeObject("media", file.key);
    }
  },
);

zaytraTest(
  {
    sc: "SC-cd6j",
    workflow,
    aspect: "happy-path",
    title: "the deletion of a signing configuration does not publish or resolve its secret",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    // No secret store of this stand can resolve the reference, so a lookup would fail the command.
    const secretRef = `vault://unreachable.invalid/${media.owner.organizationId}/signing`;
    const id = await media.configuration({ signingMode: "hmac-v1", secretRef });
    expect(await media.remove(id)).toEqual({ deletedConfigurationId: id, userErrors: [] });
    expect(await media.row("cdn_configurations", id)).toBeUndefined();
    const [event, ...others] = await media.events("cdnConfigurationDeleted");
    expect(others).toEqual([]);
    expect(event.payload).toEqual({ cdnConfigurationId: id, projectId: media.projectId });
    const [audit] = await media.audits("cdnConfigurationDeleted");
    expect(audit).toMatchObject({ command: "cdnConfigurationDelete", action: "DELETE" });
    expect(JSON.stringify([event, audit])).not.toContain("vault://");
  },
);

zaytraTest(
  {
    sc: "SC-cd4f",
    workflows: [workflow, "media.cdnConfigurationUpdate"],
    aspect: "error",
    title: "an update that waits behind a deletion finds nothing to change",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const id = await media.configuration();
    const gate = await connectDatabase(endpoints.databases.business);
    try {
      await gate.query("BEGIN");
      await gate.query("SELECT 1 FROM media.cdn_configurations WHERE id=$1 FOR UPDATE", [id]);
      const removal = media.commands.remove(id);
      const removing = await media.broker.start(removal);
      expect(removing.status, JSON.stringify(removing.error)).toBe(202);
      await blockedBy(endpoints.databases.business, gate);
      const change = media.commands.update(id, [fields({ pathPrefix: "late" })]);
      const updating = await media.broker.start(change);
      expect(updating.status, JSON.stringify(updating.error)).toBe(202);
      await gate.query("ROLLBACK");
      const removed = await media.broker.finish<Deleted>(removing.data!.workflowId, removal);
      expect(removed.result).toEqual({ deletedConfigurationId: id, userErrors: [] });
      recordWorkflowExecution({ workflow: removal.operation, ok: true });
      const updated = await media.broker.finish(updating.data!.workflowId, change);
      expect(updated.result).toMatchObject({
        configuration: null,
        operationResults: [],
        userErrors: [{ code: "NOT_FOUND" }],
      });
      recordWorkflowExecution({ workflow: change.operation, ok: false, errorCode: "NOT_FOUND" });
    } finally {
      await gate.end();
    }
    expect(await media.row("cdn_configurations", id)).toBeUndefined();
    expect(await media.events("cdnConfigurationUpdated")).toEqual([]);
  },
);

zaytraTest(
  {
    sc: ["SC-cd4g", "SC-cd8q"],
    workflow,
    aspect: "idempotency",
    title: "a retry joins the deletion, and a command after the window finds nothing",
  },
  async ({ request, endpoints }) => {
    const media = await mediaSettings(request, endpoints);
    const id = await media.configuration();
    const at = Date.now();
    const first = await media.run<Deleted>(media.commands.remove(id, { at }));
    expect(first.result).toEqual({ deletedConfigurationId: id, userErrors: [] });
    const retry = await media.run<Deleted>(media.commands.remove(id, { at: at + WINDOW - 1 }));
    expect(retry).toEqual(first);
    const later = await media.run<Deleted>(media.commands.remove(id, { at: at + WINDOW }));
    expect(later.workflowId).not.toBe(first.workflowId);
    expect(later.result).toMatchObject(missing);
    expect(await media.events("cdnConfigurationDeleted")).toHaveLength(1);
  },
);
