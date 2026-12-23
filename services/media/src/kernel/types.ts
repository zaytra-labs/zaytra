import type {
  BaseKernelServices,
  ScriptContext as BaseScriptContext,
  TransactionScript as BaseTransactionScript,
} from "@zaytra/service-runtime";
import type { Repository } from "../repositories";
import type { WorkflowRegistry } from "@zaytra/service-runtime";

/**
 * Logger interface for the media service
 */
export interface Logger {
  debug(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

/**
 * Extended services for media microservice
 */
export interface MediaKernelServices extends BaseKernelServices {
  readonly repository: Repository;
  readonly storage: import("../infrastructure/S3Client.js").S3Client;
  readonly workflow: WorkflowRegistry;
}

/**
 * Script context for media service
 */
export type ScriptContext = BaseScriptContext;

export interface RunScriptContext {
  readonly projectId: string;
  readonly organizationId: string;
  readonly userId?: string;
  readonly requestId?: string;
  readonly locale?: string;
}

/**
 * Transaction script for media service
 */
export type TransactionScript<TParams = any, TResult = any> = BaseTransactionScript<
  TParams,
  TResult,
  MediaKernelServices
>;

/**
 * Kernel error
 */
export class KernelError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly details?: any,
  ) {
    super(message);
    this.name = "KernelError";
  }
}
