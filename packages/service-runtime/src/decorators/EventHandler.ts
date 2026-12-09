import "reflect-metadata";
import type {
  DomainEvent,
  EventHandlerDelivery,
  EventOf,
  EventType,
} from "@zaytra/event-contracts";
import type { BrokerCallContext } from "../broker/BrokerCallContext.js";
import { collectContributions, type ServiceContributions } from "@zaytra/service-config";

// Registered symbols: the `platform` entry bundles its own copy of this module.
export const EVENT_HANDLER_METADATA_KEY = Symbol.for("broker:eventHandler");
export const BATCH_EVENT_HANDLER_METADATA_KEY = Symbol.for("broker:batchEventHandler");

/**
 * Event types from the contributions registry. The list is computed when the handler is registered, when
 * bootstrap has already loaded the declarations of all services, not when the module is imported.
 */
export interface ContributedEventTypes {
  readonly contributions: keyof ServiceContributions<string>;
  readonly select: (value: unknown, service: string) => readonly string[];
}

/** Events that services declared in the `key` registry; `select` extracts the types from an entry. */
export function contributions<K extends keyof ServiceContributions<string>>(
  key: K,
  select: (
    value: NonNullable<ServiceContributions<string>[K]>,
    service: string,
  ) => readonly string[] = (value) => value as unknown as readonly string[],
): ContributedEventTypes {
  return Object.freeze({
    contributions: key,
    select: select as ContributedEventTypes["select"],
  });
}

export interface EventHandlerMetadata {
  /** Exact event types; validated when the handler class registers its actions. */
  eventTypes: string[] | ContributedEventTypes;
  /** What to do if the registry yields no types: abort startup or not subscribe. */
  emptyList?: "fail" | "skip";
  retryPolicy: {
    maxAttempts: number;
    intervalSeconds: number;
    backoffRate: number;
  };
}

export type BatchEventHandlerMetadata = EventHandlerMetadata;

export interface EventHandlerOptions {
  retry?: Partial<EventHandlerMetadata["retryPolicy"]>;
  /** Only for a list from the registry: `fail` by default. */
  emptyList?: "fail" | "skip";
}

/** Input of a single event handler. */
export interface EventHandlerParams<TEvent extends DomainEvent = DomainEvent> {
  event: TEvent;
  delivery: EventHandlerDelivery;
}

/** Input of a batch event handler: a compatible group of events of the subscribed types. */
export interface BatchEventHandlerParams<TEvent extends DomainEvent = DomainEvent> {
  /** The payload of each event is passed once, inside the event. */
  events: TEvent[];
  deliveries: EventHandlerDelivery[];
}

/**
 * Method decorator that accepts only a handler whose input matches `TParams`, so a handler of
 * `projectUpdated` cannot declare the payload of another event.
 */
export type TypedEventHandlerDecorator<TParams> = <
  TMethod extends (params: TParams, context: BrokerCallContext) => Promise<unknown>,
>(
  target: object,
  propertyKey: string | symbol,
  descriptor: TypedPropertyDescriptor<TMethod>,
) => TypedPropertyDescriptor<TMethod>;

/**
 * Subscribes a method to one or more public event types, one event per call. Internal platform
 * events are not part of `EventType` and do not compile here.
 */
export function EventHandler<T extends EventType>(
  eventTypes: T | readonly T[],
  options: EventHandlerOptions = {},
): TypedEventHandlerDecorator<EventHandlerParams<EventOf<T>>> {
  return defineEventHandlerMetadata(EVENT_HANDLER_METADATA_KEY, eventTypes, options);
}

/** Subscribes a method to one or more public event types, a compatible group per call. */
export function BatchEventHandler<T extends EventType>(
  eventTypes: T | readonly T[],
  options: EventHandlerOptions = {},
): TypedEventHandlerDecorator<BatchEventHandlerParams<EventOf<T>>> {
  return defineEventHandlerMetadata(BATCH_EVENT_HANDLER_METADATA_KEY, eventTypes, options);
}

/** An event of a type known only at startup: its payload is an object without a static shape. */
type RegisteredEvent = DomainEvent<string, Record<string, unknown>>;

/**
 * Platform-only subscription to types known at startup from service contributions (Audit,
 * Notifications), internal events included. Not part of the public framework API.
 */
export function PlatformEventHandler(
  eventTypes: readonly string[] | ContributedEventTypes,
  options: EventHandlerOptions = {},
): TypedEventHandlerDecorator<EventHandlerParams<RegisteredEvent>> {
  return defineEventHandlerMetadata(EVENT_HANDLER_METADATA_KEY, eventTypes, options);
}

/** Batch variant of {@link PlatformEventHandler}. Not part of the public framework API. */
export function PlatformBatchEventHandler(
  eventTypes: readonly string[] | ContributedEventTypes,
  options: EventHandlerOptions = {},
): TypedEventHandlerDecorator<BatchEventHandlerParams<RegisteredEvent>> {
  return defineEventHandlerMetadata(BATCH_EVENT_HANDLER_METADATA_KEY, eventTypes, options);
}

/**
 * Rejects subscriptions that cannot be delivered exactly: catch-all, blank or repeated types.
 * Called on registration so an invalid declaration stops the service before it starts.
 */
export function assertEventHandlerTypes(eventTypes: readonly unknown[], method: string): void {
  if (eventTypes.length === 0) {
    throw new Error(`Event handler ${method} must declare at least one event type`);
  }
  const seen = new Set<string>();
  for (const eventType of eventTypes) {
    if (typeof eventType !== "string" || eventType.trim().length === 0) {
      throw new Error(`Event handler ${method} declares an empty event type`);
    }
    if (eventType === "*") {
      throw new Error(`Event handler ${method} cannot subscribe to all events`);
    }
    if (seen.has(eventType)) {
      throw new Error(`Event handler ${method} declares event type ${eventType} more than once`);
    }
    seen.add(eventType);
  }
}

/**
 * Handler event types at registration time. `null` means the registry is empty and the handler is declared with
 * `emptyList: "skip"`: there is no subscription.
 */
export function resolveEventHandlerTypes(metadata: EventHandlerMetadata): string[] | null {
  if (Array.isArray(metadata.eventTypes)) return metadata.eventTypes;
  const source = metadata.eventTypes as ContributedEventTypes;
  const types = [
    ...new Set(
      collectContributions(source.contributions).flatMap(({ service, value }) =>
        source.select(value, service),
      ),
    ),
  ].sort();
  return types.length === 0 && metadata.emptyList === "skip" ? null : types;
}

function defineEventHandlerMetadata(
  key: symbol,
  eventTypes: string | readonly string[] | ContributedEventTypes,
  options: EventHandlerOptions,
) {
  return function <TMethod>(
    target: object,
    propertyKey: string | symbol,
    descriptor: TypedPropertyDescriptor<TMethod>,
  ): TypedPropertyDescriptor<TMethod> {
    const metadata: EventHandlerMetadata = {
      eventTypes:
        typeof eventTypes === "string"
          ? [eventTypes]
          : Array.isArray(eventTypes)
            ? [...eventTypes]
            : (eventTypes as ContributedEventTypes),
      ...(options.emptyList ? { emptyList: options.emptyList } : {}),
      retryPolicy: {
        maxAttempts: options.retry?.maxAttempts ?? 3,
        intervalSeconds: options.retry?.intervalSeconds ?? 1,
        backoffRate: options.retry?.backoffRate ?? 2,
      },
    };

    Reflect.defineMetadata(key, metadata, target, propertyKey);
    return descriptor;
  };
}
