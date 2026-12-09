import { PreloadNotFoundError } from "@zaytra/graphql-resolver";
import { requireRouter, epochDate } from "./helpers.js";
import { WorkflowControlType } from "./WorkflowControlType.js";

interface Props {
  workflowInternalId: string;
  first?: number | null;
  after?: string | null;
  last?: number | null;
  before?: string | null;
  includeOutput?: boolean | null;
}

interface StepConnectionData {
  edges: Array<{ cursor: string; node: Record<string, unknown> }>;
  pageInfo: {
    hasNextPage: boolean;
    hasPreviousPage: boolean;
    startCursor: string | null;
    endCursor: string | null;
  };
  totalCount: number;
}

export class WorkflowStepConnectionResolver extends WorkflowControlType<Props, StepConnectionData> {
  async $preload(): Promise<StepConnectionData> {
    const workflow = await this.$ctx.loaders.workflow.load(this.$props.workflowInternalId);
    if (!workflow) throw new PreloadNotFoundError("DBOS workflow not found");
    const size = pageSize(this.$props);
    const response = await requireRouter(this.$ctx.router).read(workflow.applicationId, {
      type: "list_steps",
      workflow_id: workflow.workflowId,
      load_output: false,
      offset: 0,
      limit: 10_001,
    });
    const allRows = response.output ?? [];
    if (allRows.length > 10_000) {
      throw new Error("Workflow step connection exceeds the supported 10000 item bound");
    }
    const { start, end } = pageRange(this.$props, allRows.length, size);
    const edges = allRows.slice(start, end).map((step, index) => ({
      cursor: encodeCursor(workflow.id, start + index + 1, this.$props.includeOutput ?? false),
      node: {
        functionId: step.function_id,
        name: step.function_name,
        output: null,
        error: null,
        childWorkflow: null,
        startedAt: epochDate(step.started_at_epoch_ms),
        completedAt: epochDate(step.completed_at_epoch_ms),
      },
    }));
    return {
      edges,
      pageInfo: {
        hasNextPage: end < allRows.length,
        hasPreviousPage: start > 0,
        startCursor: edges[0]?.cursor ?? null,
        endCursor: edges.at(-1)?.cursor ?? null,
      },
      totalCount: allRows.length,
    };
  }
  edges() {
    return this.$get("edges");
  }
  pageInfo() {
    return this.$get("pageInfo");
  }
  totalCount() {
    return this.$get("totalCount");
  }
}

function pageSize(props: Props): number {
  if ((props.first == null) === (props.last == null)) {
    if (props.first == null && props.last == null) return 20;
    throw new Error("Exactly one of first or last must be provided");
  }
  if (props.first != null && props.before != null) throw new Error("before is invalid with first");
  if (props.last != null && props.after != null) throw new Error("after is invalid with last");
  const size = props.first ?? props.last!;
  if (!Number.isInteger(size) || size < 1 || size > 100) {
    throw new Error("Step page size must be between 1 and 100");
  }
  return size;
}

function pageRange(props: Props, totalCount: number, size: number): { start: number; end: number } {
  if (props.first != null || props.last == null) {
    const start = props.after ? decodeCursor(props.after, props) : 0;
    return { start: Math.min(start, totalCount), end: Math.min(start + size, totalCount) };
  }
  const end = props.before
    ? Math.min(decodeCursor(props.before, props) - 1, totalCount)
    : totalCount;
  return { start: Math.max(0, end - size), end };
}

function encodeCursor(workflowId: string, offset: number, includeOutput: boolean): string {
  return Buffer.from(JSON.stringify({ v: 1, workflowId, offset, includeOutput })).toString(
    "base64url",
  );
}

function decodeCursor(cursor: string, props: Props): number {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    throw new Error("Invalid workflow step cursor");
  }
  const record = value as Record<string, unknown>;
  if (
    !record ||
    record.v !== 1 ||
    record.workflowId !== props.workflowInternalId ||
    record.includeOutput !== (props.includeOutput ?? false) ||
    !Number.isSafeInteger(record.offset) ||
    (record.offset as number) < 1
  ) {
    throw new Error("Workflow step cursor does not match this connection");
  }
  return record.offset as number;
}
