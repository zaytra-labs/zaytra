import { Logger, OnModuleInit } from "@nestjs/common";
import { ServiceBroker } from "./ServiceBroker.js";
import { ACTION_METADATA_KEY, type ActionDecoratorMetadata } from "../decorators/Action.js";
import type { BrokerCallContext } from "./BrokerCallContext.js";
import "reflect-metadata";
import { getMethodNames } from "./EventHandlers.js";

/**
 * Base class for services that register broker actions.
 * Subclasses can use @Action decorator on methods to automatically register them.
 *
 * @example
 * @Injectable()
 * class IamActions extends BrokerActions {
 *   constructor(@InjectBroker("iam") broker: ServiceBroker) {
 *     super(broker);
 *   }
 *
 *   @Action("getCurrentUser")
 *   @ActionSchema(getCurrentUserSchema)
 *   async getCurrentUser(params: GetCurrentUserParams): Promise<GetCurrentUserResult> {
 *     // Implementation
 *   }
 *
 *   @Action("authorize")
 *   async authorize(params: AuthorizeParams): Promise<AuthorizeResult> {
 *     // Implementation
 *   }
 * }
 */
export abstract class BrokerActions implements OnModuleInit {
  protected readonly logger: Logger;

  constructor(protected readonly broker: ServiceBroker) {
    this.logger = new Logger(this.constructor.name);
  }

  /**
   * Returns the service broker instance.
   */
  getBroker(): ServiceBroker {
    return this.broker;
  }

  /**
   * Called by NestJS when the module initializes.
   * Scans for @Action decorated methods and registers them with the broker.
   */
  onModuleInit(): void {
    const registered = registerActionMethods(this, this.broker);
    if (registered.length > 0) {
      this.logger.debug(`Registered actions: ${registered.join(", ")}`);
    }
  }
}

/** Registers the instance's `@Action` methods as broker actions. */
export function registerActionMethods(
  instance: object,
  broker: ServiceBroker,
  wrap: (
    method: (params: unknown, context: BrokerCallContext) => Promise<unknown>,
    label: string,
  ) => (params: unknown, context: BrokerCallContext) => Promise<unknown> = (method) => method,
): string[] {
  const prototype = Object.getPrototypeOf(instance);
  const registered: string[] = [];
  for (const methodName of getMethodNames(prototype)) {
    const metadata = Reflect.getMetadata(ACTION_METADATA_KEY, prototype, methodName) as
      ActionDecoratorMetadata | undefined;
    if (!metadata) {
      continue;
    }
    const method = (instance as Record<string, unknown>)[methodName] as (
      params: unknown,
      context: BrokerCallContext,
    ) => Promise<unknown>;
    broker.register(
      metadata.actionName,
      wrap(method.bind(instance), `${instance.constructor.name}.${methodName}`),
      metadata.metadata,
    );
    registered.push(metadata.actionName);
  }
  return registered;
}
