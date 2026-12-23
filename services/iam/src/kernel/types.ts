import type {
  BaseKernelServices,
  ScriptContext as BaseScriptContext,
  TransactionScript as BaseTransactionScript,
} from "@zaytra/service-runtime";
import type { WorkflowRegistry } from "@zaytra/service-runtime";
import type { Repository } from "../repositories/Repository.js";
import type { ApplicationAuthAdminManagementService } from "../services/ApplicationAuthAdminManagementService.js";
import type { ApplicationOAuthClientManagementService } from "../services/ApplicationOAuthClientManagementService.js";

export interface IamRequestContext {
  readonly requestId: string;
  readonly requestTimestamp: number;
  readonly locale: string;
}

export interface IamAccountScriptContext extends IamRequestContext {
  readonly userId: string;
}

export interface IamOrganizationScriptContext extends IamAccountScriptContext {
  readonly organizationId: string;
}

export interface IamRunScriptContext extends IamOrganizationScriptContext {
  readonly projectId: string;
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
  readonly applicationTokenValidation: import("../services/ApplicationTokenValidationService.js").ApplicationTokenValidationService;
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
