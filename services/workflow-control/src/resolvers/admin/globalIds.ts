import {
  decodeGlobalId,
  encodeGlobalId,
  GLOBAL_ID_NAMESPACE,
  GlobalIdEntity,
} from "@zaytra/graphql-global-id";

export interface WorkflowIdentity {
  applicationId: string;
  workflowId: string;
}

export function encodeWorkflowId(identity: WorkflowIdentity): string {
  return encodeComposite(GlobalIdEntity.DbosWorkflow, identity);
}

export function decodeWorkflowId(value: string): WorkflowIdentity {
  return decodeComposite<WorkflowIdentity>(value, GlobalIdEntity.DbosWorkflow, [
    "applicationId",
    "workflowId",
  ]);
}

export function encodeApplicationId(id: string): string {
  return encodeGlobalId(GLOBAL_ID_NAMESPACE, GlobalIdEntity.DbosApplication, id);
}

export function decodeApplicationId(value: string): string {
  return decodeSimple(value, GlobalIdEntity.DbosApplication);
}

export function encodeExecutorId(applicationId: string, id: string): string {
  return encodeComposite(GlobalIdEntity.DbosExecutor, { applicationId, id });
}

export function decodeExecutorId(value: string): { applicationId: string; id: string } {
  return decodeComposite(value, GlobalIdEntity.DbosExecutor, ["applicationId", "id"]);
}

function encodeComposite(type: GlobalIdEntity, value: object): string {
  const id = Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
  return encodeGlobalId(GLOBAL_ID_NAMESPACE, type, id);
}

function decodeSimple(value: string, type: GlobalIdEntity): string {
  const decoded = decodeGlobalId(value);
  if (decoded.namespace !== GLOBAL_ID_NAMESPACE || decoded.typeName !== type) {
    throw new Error(`Expected ${type} Global ID`);
  }
  return decoded.id;
}

function decodeComposite<T extends object>(
  value: string,
  type: GlobalIdEntity,
  fields: readonly (keyof T)[],
): T {
  const encoded = decodeSimple(value, type);
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    throw new Error(`Invalid ${type} Global ID`);
  }
  if (!parsed || typeof parsed !== "object") throw new Error(`Invalid ${type} Global ID`);
  for (const field of fields) {
    if (typeof (parsed as Record<string, unknown>)[field as string] !== "string") {
      throw new Error(`Invalid ${type} Global ID`);
    }
  }
  return parsed as T;
}
