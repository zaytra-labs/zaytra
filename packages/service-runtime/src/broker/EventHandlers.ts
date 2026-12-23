import { Logger, OnModuleInit } from "@nestjs/common";
import { ServiceBroker } from "./ServiceBroker.js";
import {
  assertEventHandlerTypes,
  BATCH_EVENT_HANDLER_METADATA_KEY,
  EVENT_HANDLER_METADATA_KEY,
  resolveEventHandlerTypes,
  type EventHandlerMetadata,
} from "../decorators/EventHandler.js";
import "reflect-metadata";
import type { BrokerCallContext } from "./BrokerCallContext.js";

const BATCH_EVENT_ACTION_SUFFIX = ":batch";

export type EventHandlerMethod = (params: unknown, context: BrokerCallContext) => Promise<unknown>;

/** Wraps the handler call, for example in the service context. */
export type HandlerInvocationWrapper = (
  method: EventHandlerMethod,
  label: string,
) => EventHandlerMethod;

export abstract class EventHandlers implements OnModuleInit {
  protected readonly logger: Logger;

  constructor(protected readonly broker: ServiceBroker) {
    this.logger = new Logger(this.constructor.name);
  }

  onModuleInit(): void {
    const registered = registerEventHandlerMethods(this, this.broker);
    if (registered.length > 0) {
      this.logger.debug(`Registered event handlers: ${registered.join(", ")}`);
    }
  }
}

/**
 * Registers `@EventHandler`/`@BatchEventHandler` methods as broker actions. All declarations
 * are validated first, so a rejected class does not leave a partial subscription.
 */
export function registerEventHandlerMethods(
  instance: object,
  broker: ServiceBroker,
  wrap: HandlerInvocationWrapper = (method) => method,
): string[] {
  const prototype = Object.getPrototypeOf(instance);
  const registrations: Array<{
    action: string;
    method: EventHandlerMethod;
    metadata: EventHandlerMetadata;
  }> = [];
  const owners = new Map<string, string>();

  for (const methodName of getMethodNames(prototype)) {
    for (const [key, suffix] of [
      [EVENT_HANDLER_METADATA_KEY, ""],
      [BATCH_EVENT_HANDLER_METADATA_KEY, BATCH_EVENT_ACTION_SUFFIX],
    ] as const) {
      const metadata = Reflect.getMetadata(key, prototype, methodName) as
        EventHandlerMetadata | undefined;
      if (!metadata) {
        continue;
      }
      const label = `${instance.constructor.name}.${methodName}`;
      const eventTypes = resolveEventHandlerTypes(metadata);
      if (!eventTypes) {
        continue;
      }
      assertEventHandlerTypes(eventTypes, label);
      const method = wrap(
        ((instance as Record<string, unknown>)[methodName] as EventHandlerMethod).bind(instance),
        label,
      );
      for (const eventType of eventTypes) {
        const action = `${eventType}${suffix}`;
        const owner = owners.get(action);
        if (owner) {
          throw new Error(
            `Event handler ${label} conflicts with ${owner} for ${suffix ? "batch" : "single"} event ${eventType}`,
          );
        }
        owners.set(action, label);
        registrations.push({ action, method, metadata });
      }
    }
  }

  for (const { action, method, metadata } of registrations) {
    broker.register(`${broker.serviceName}.${action}`, method, {
      retryPolicy: metadata.retryPolicy,
    });
  }
  return registrations.map(({ action }) => action);
}

/** Method names of the class and its ancestors, without the constructor. */
export function getMethodNames(prototype: object): string[] {
  const methods: string[] = [];
  let currentProto = prototype;

  while (currentProto && currentProto !== Object.prototype) {
    const names = Object.getOwnPropertyNames(currentProto).filter((name) => {
      if (name === "constructor") {
        return false;
      }
      const descriptor = Object.getOwnPropertyDescriptor(currentProto, name);
      return descriptor && typeof descriptor.value === "function";
    });

    methods.push(...names);
    currentProto = Object.getPrototypeOf(currentProto);
  }

  return [...new Set(methods)];
}
