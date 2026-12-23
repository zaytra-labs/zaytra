import { blockedBy, holdLock } from "../../../../fixtures/broker.js";
import {
  eventOf,
  fields,
  mediaSettings,
  rule,
  type OperationResult,
  type UserError,
} from "../../../../fixtures/cdn.js";
import { connectDatabase } from "../../../../fixtures/database.js";
import { test } from "../../../../fixtures/api.js";
import { expect, recordWorkflowExecution, zaytraTest } from "../../../../fixtures/testing.js";

type Media = Awaited<ReturnType<typeof mediaSettings>>;
type Command = Parameters<Media["broker"]["start"]>[0];

/** Kills the worker after the local commit, while the publication about the setting is blocked. */
async function crashBeforePublication(
  request: Parameters<typeof mediaSettings>[0],
  database: string,
  media: Media,
  id: string,
  command: Command,
  committed: () => Promise<void>,
) {
  expect(process.env.E2E_CONTROL_URL).toBeTruthy();
  const gate = await connectDatabase(database);
  try {
    await holdLock(
      gate,
      JSON.stringify([
        "domain_events_sequence:v1",
        "organization",
        media.organizationId,
        "CdnConfiguration",
        id,
      ]),
    );
    const accepted = await media.broker.start(command);
    expect(accepted.status, JSON.stringify(accepted.error)).toBe(202);
    await blockedBy(database, gate);
    await committed();
    const restart = await request.post(`${process.env.E2E_CONTROL_URL}/restart-worker`, {
      headers: { authorization: `Bearer ${process.env.E2E_CONTROL_TOKEN}` },
      timeout: 45_000,
    });
    expect(restart.status(), await restart.text()).toBe(200);
    return accepted.data!.workflowId;
  } finally {
    await gate.end();
  }
}

zaytraTest(
  {
    sc: "SC-cd5w",
    workflow: "media.cdnConfigurationDelete",
    aspect: "recovery",
    title: "a worker crash after the deletion ends in one event and full success",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(150_000);
    const media = await mediaSettings(request, endpoints);
    const id = await media.configuration();
    const command = media.commands.remove(id);
    const database = endpoints.databases.business;
    const workflowId = await crashBeforePublication(
      request,
      database,
      media,
      id,
      command,
      async () => {
        expect(await media.row("cdn_configurations", id)).toBeUndefined();
        expect(await media.events("cdnConfigurationDeleted")).toEqual([]);
      },
    );
    const finished = await media.broker.finish(workflowId, command, 90_000);
    expect(finished.result, JSON.stringify(finished.error)).toEqual({
      deletedConfigurationId: id,
      userErrors: [],
    });
    recordWorkflowExecution({ workflow: command.operation, ok: true });
    expect(await media.events("cdnConfigurationDeleted")).toEqual([
      expect.objectContaining({
        ...eventOf(media, { type: "CdnConfiguration", id }),
        emit_key: `cdnConfiguration:${id}`,
        payload: { cdnConfigurationId: id, projectId: media.projectId },
      }),
    ]);
    expect(await media.audits("cdnConfigurationDeleted")).toHaveLength(1);
  },
);

zaytraTest(
  {
    sc: "SC-cu9e",
    workflow: "media.cdnConfigurationUpdate",
    aspect: "recovery",
    title: "a retried publication names only the applied positions with their own times",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(150_000);
    const media = await mediaSettings(request, endpoints);
    const id = await media.configuration();
    const deleted = await media.routingRule(id);
    const published = (await media.events("cdnConfigurationUpdated")).length;
    const command = media.commands.update(id, [
      fields({ pathPrefix: "v2" }),
      rule("Delete", {}, deleted),
      rule("Update", { priority: 5 }, deleted, 1),
    ]);
    // The service stores the time of each position with its result, before the publication.
    let recorded: { groupId: string; positions: number[]; appliedAt: string }[] = [];
    const workflowId = await crashBeforePublication(
      request,
      endpoints.databases.business,
      media,
      id,
      command,
      async () => {
        recorded = (
          await media.db(
            `SELECT application FROM media.command_result,
               jsonb_array_elements(result #> '{value,changes,applications}') AS application
             WHERE operation LIKE 'cdnConfigurationUpdate:%'
               AND application->'subject'->>'id'=$1
             ORDER BY (application->>'applicationSequence')::bigint DESC LIMIT 2`,
            [id],
          )
        )
          .map(({ application }) => application)
          .reverse();
      },
    );
    expect(recorded.map(({ positions }) => positions)).toEqual([[0], [1]]);
    expect(recorded[0]!.appliedAt).not.toBe(recorded[1]!.appliedAt);
    const { result, error } = await media.broker.finish<{
      operationResults: OperationResult[];
      userErrors: UserError[];
    }>(workflowId, command, 90_000);
    expect(result, JSON.stringify(error)).toBeDefined();
    expect(result!.operationResults.map(({ applied }) => applied)).toEqual([true, true, false]);
    recordWorkflowExecution({ workflow: command.operation, ok: false, errorCode: "NOT_FOUND" });
    const events = (await media.events("cdnConfigurationUpdated")).slice(published);
    expect(events.map(({ payload }) => payload)).toEqual([
      {
        cdnConfigurationId: id,
        projectId: media.projectId,
        changedOperationTypes: ["fields", "routingRule"],
      },
    ]);
    // Each applied position is a private fact with the time and group of its own transaction.
    const audits = (await media.audits("cdnConfigurationUpdated")).slice(published);
    expect(audits.map(({ applications }) => applications)).toEqual(
      recorded.map((application) => [application]),
    );
    expect(audits.map(({ operations }) => operations)).toMatchObject([
      [{ position: 0, action: "UPDATE" }],
      [{ position: 1, action: "DELETE" }],
    ]);
  },
);
