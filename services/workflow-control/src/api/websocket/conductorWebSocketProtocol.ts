export const conductorWebSocketPath =
  "/conductor/v1alpha1/websocket/{appName}/{conductorKey}" as const;

export const conductorMessageTypes = [
  "executor_info",
  "recovery",
  "exist_pending_workflows",
] as const;

export type ConductorMessageType = (typeof conductorMessageTypes)[number];

interface Message<TType extends ConductorMessageType> {
  type: TType;
  request_id: string;
}

interface Response<TType extends ConductorMessageType> extends Message<TType> {
  error_message?: string;
}

interface SuccessResponse<TType extends ConductorMessageType> extends Response<TType> {
  success: boolean;
}

export interface ConductorCommandMap {
  executor_info: Message<"executor_info">;
  recovery: Message<"recovery"> & { executor_ids: string[] };
  exist_pending_workflows: Message<"exist_pending_workflows"> & {
    executor_id: string;
    application_version: string;
  };
}
export interface ExecutorResponseMap {
  executor_info: Response<"executor_info"> & {
    executor_id: string;
    application_version: string;
    hostname: string;
    language: string;
    dbos_version: string;
    executor_metadata?: Record<string, unknown>;
  };
  recovery: SuccessResponse<"recovery">;
  exist_pending_workflows: Response<"exist_pending_workflows"> & { exist: boolean };
}

export type ConductorCommand<TType extends ConductorMessageType = ConductorMessageType> =
  ConductorCommandMap[TType];
export type ExecutorResponse<TType extends ConductorMessageType = ConductorMessageType> =
  ExecutorResponseMap[TType];

export function isConductorMessageType(value: unknown): value is ConductorMessageType {
  return conductorMessageTypes.includes(value as ConductorMessageType);
}
