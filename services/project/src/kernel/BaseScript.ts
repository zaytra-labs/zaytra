import { ValidationError, AuthorizationError, inTransactionalStep } from "@zaytra/service-runtime";
import type { ProjectKernelServices } from "./types.js";
import { getContext } from "../context/index.js";

export abstract class BaseScript<TParams, TResult> {
  protected readonly services: ProjectKernelServices;
  protected readonly repository: ProjectKernelServices["repository"];
  protected readonly logger: ProjectKernelServices["logger"];
  protected readonly broker: ProjectKernelServices["broker"];

  /**
   * Transaction manager for @Transactional() decorator
   */
  protected readonly txManager: ProjectKernelServices["repository"]["txManager"];

  constructor(services: ProjectKernelServices) {
    this.services = services;
    this.repository = services.repository;
    this.logger = services.logger;
    this.broker = services.broker;
    this.txManager = services.repository.txManager;
  }

  /**
   * Main entry point - wraps execute with error handling
   */
  async run(params: TParams): Promise<TResult> {
    try {
      return await this.execute(params);
    } catch (error) {
      if (inTransactionalStep()) throw error;
      if (!(error instanceof ValidationError) && !(error instanceof AuthorizationError)) {
        this.logger.error({ error }, `${this.constructor.name} failed`);
      }
      return this.handleError(error);
    }
  }

  /**
   * Override in subclass - main business logic
   */
  protected abstract execute(params: TParams): Promise<TResult>;

  /**
   * Override in subclass - error handling.
   * Check for ValidationError/AuthorizationError to return errors.
   */
  protected abstract handleError(error: unknown): TResult;

  /**
   * Helper: get current service context
   */
  protected get context() {
    return getContext();
  }

  /**
   * Helper: get current locale
   */
  protected getLocale(): string {
    if (!this.context.locale) {
      throw new Error("Locale is required in service context");
    }
    return this.context.locale;
  }

  /**
   * Helper: execute another script (composition)
   */
  protected executeScript<P, R>(
    ScriptClass: new (services: ProjectKernelServices) => BaseScript<P, R>,
    params: P,
  ): Promise<R> {
    const script = new ScriptClass(this.services);
    return script.run(params);
  }
}
