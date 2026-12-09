import type { CommandRequest } from "../graphql/operation-types";

export interface CommandFormValues {
  reason: string;
  startStep: number | null;
  version?: string;
  queueName: string;
  partition: string;
  newId: string;
  cancelChildren: boolean;
}

export function buildCommandInput(
  kind: CommandRequest["kind"],
  targetId: string,
  values: CommandFormValues,
): CommandRequest | null {
  const reason = values.reason.trim() || undefined;
  const common = { workflowId: targetId, reason };
  const queueName = values.queueName.trim() || undefined;
  switch (kind) {
    case "fork":
      if (values.startStep === null) {
        return null;
      }
      return {
        kind,
        input: {
          ...common,
          startStep: values.startStep,
          applicationVersion: values.version,
          queueName,
          queuePartitionKey: values.partition.trim() || undefined,
          newWorkflowId: values.newId.trim() || undefined,
        },
      };
    case "resume":
      return { kind, input: { ...common, queueName } };
    case "cancel":
      return { kind, input: { ...common, cancelChildren: values.cancelChildren } };
    case "recover":
      return { kind, input: { executorIncarnationId: targetId, reason } };
  }
}
