import type {
  BaseKernelServices,
  ScriptContext as BaseScriptContext,
  TransactionScript as BaseTransactionScript,
} from "@zaytra/service-runtime";
import type { WorkflowRegistry } from "@zaytra/service-runtime";
import type { Repository } from "../repositories/Repository.js";
import type { NameResolver } from "../cache/index.js";
import type { ApplicationAuthAdminManagementService } from "../services/ApplicationAuthAdminManagementService.js";
import type { ApplicationOAuthClientManagementService } from "../services/ApplicationOAuthClientManagementService.js";

export interface IamRunScriptContext {
  readonly requestId: string;
  readonly requestTimestamp: number;
  readonly userId: string;
  readonly organizationId: string;
  readonly projectId: string;
  readonly locale: string;
}

/**
 * Logger interface for the users service
 */
export interface Logger {
  debug(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

/**
 * Extended services for IAM microservice
 */
export interface IamKernelServices extends BaseKernelServices {
  readonly repository: Repository;
  readonly nameResolver: NameResolver;
  readonly workflow: WorkflowRegistry;
  readonly applicationAuthAdminManagement: ApplicationAuthAdminManagementService;
  readonly applicationOAuthClientManagement: ApplicationOAuthClientManagementService;
}

/**
 * @deprecated Use IamKernelServices instead
 */
export type UsersKernelServices = IamKernelServices;

/**
 * Script context for users service
 */
export type ScriptContext = BaseScriptContext;

/**
 * Transaction script for users service
 */
export type TransactionScript<TParams = unknown, TResult = unknown> = BaseTransactionScript<
  TParams,
  TResult,
  UsersKernelServices
>;

/**
 * Kernel error
 */
export class KernelError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "KernelError";
  }
}
