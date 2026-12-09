import DataLoader from "dataloader";
import type { Repository } from "../repositories/Repository.js";
import type { CommandRouter } from "../control/commandRouter.js";
import type { WorkflowOutput } from "../api/websocket/conductorWebSocketProtocol.js";
import type { Application, Executor } from "../repositories/models/index.js";
import type { WorkflowDefinition } from "../repositories/WorkflowDefinitionRepository.js";
import type { WorkflowRun } from "../repositories/WorkflowRunRepository.js";

function entityLoader<T extends { id: string }>(
  loadMany: (ids: readonly string[]) => Promise<readonly T[]>,
): DataLoader<string, T | null> {
  return new DataLoader(async (ids: readonly string[]) => {
    const rows = await loadMany(ids);
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.map((id) => byId.get(id) ?? null);
  });
}

export class Loader {
  readonly application: DataLoader<string, Application | null>;
  readonly definition: DataLoader<string, WorkflowDefinition | null>;
  readonly executor: DataLoader<string, Executor | null>;
  readonly workflow: DataLoader<string, WorkflowRun | null>;
  readonly liveWorkflow: DataLoader<string, WorkflowOutput | null>;
  readonly workflowByIdentity: DataLoader<string, WorkflowRun | null>;

  constructor(repository: Repository, router: CommandRouter | null) {
    this.application = entityLoader((ids) => repository.applications.getByIds(ids));
    this.definition = entityLoader((ids) => repository.definitions.getByInternalIds(ids));
    this.executor = entityLoader((ids) => repository.executors.getByInternalIds(ids));
    this.workflow = entityLoader((ids) => repository.runs.getByInternalIds(ids));
    this.liveWorkflow = new DataLoader(async (ids: readonly string[]) => {
      if (!router) return ids.map(() => null);
      const rows = await repository.runs.getByInternalIds(ids);
      const byApplication = new Map<string, typeof rows>();
      for (const row of rows) {
        const values = byApplication.get(row.applicationId) ?? [];
        values.push(row);
        byApplication.set(row.applicationId, values);
      }
      const outputById = new Map<string, WorkflowOutput>();
      await Promise.all(
        [...byApplication.entries()].map(async ([applicationId, applicationRows]) => {
          const response = await router.read(applicationId, {
            type: "list_workflows",
            body: {
              workflow_uuids: applicationRows.map((row) => row.workflowId),
              sort_desc: false,
              load_input: false,
              load_output: false,
              limit: applicationRows.length,
            },
          });
          const rowByWorkflowId = new Map(applicationRows.map((row) => [row.workflowId, row.id]));
          for (const workflow of response.output) {
            const id = rowByWorkflowId.get(workflow.WorkflowUUID);
            if (id) outputById.set(id, workflow);
          }
        }),
      );
      return ids.map((id) => outputById.get(id) ?? null);
    });
    this.workflowByIdentity = new DataLoader(async (keys: readonly string[]) => {
      const identities = keys.map(parsePair);
      const grouped = new Map<string, string[]>();
      for (const identity of identities) {
        const values = grouped.get(identity.applicationId) ?? [];
        values.push(identity.value);
        grouped.set(identity.applicationId, values);
      }
      const rows = (
        await Promise.all(
          [...grouped].map(([applicationId, workflowIds]) =>
            repository.runs.getByIds(applicationId, workflowIds),
          ),
        )
      ).flat();
      const byKey = new Map(rows.map((row) => [pair(row.applicationId, row.workflowId), row]));
      return keys.map((key) => byKey.get(key) ?? null);
    });
  }
}

export function relationKey(applicationId: string, value: string): string {
  return pair(applicationId, value);
}

function pair(applicationId: string, value: string): string {
  return JSON.stringify([applicationId, value]);
}

function parsePair(key: string): { applicationId: string; value: string } {
  const [applicationId, value] = JSON.parse(key) as [string, string];
  return { applicationId, value };
}
