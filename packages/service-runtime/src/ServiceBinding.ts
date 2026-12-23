import type { ServiceBroker } from "./broker/ServiceBroker.js";

/**
 * Binding of a service object to its runtime. Objects of a service on `defineService` are created by the platform: it
 * opens the binding for the duration of the constructor, and the base class remembers it without constructor
 * arguments and `@Inject`.
 */
export interface ServiceBinding {
  readonly name: string;
  readonly broker: ServiceBroker;
  /** Wraps the workflow body: restores the service context on start and recovery. */
  workflowScope?<T>(instance: object, args: unknown[], work: () => Promise<T>): Promise<T>;
}

const BINDING = Symbol.for("zaytra.service-binding");
let constructing: ServiceBinding | undefined;

/** Creates a service object: the base class receives the binding in its constructor. */
export function constructWithBinding<T>(binding: ServiceBinding, create: () => T): T {
  const previous = constructing;
  constructing = binding;
  try {
    const instance = create();
    if (typeof instance === "object" && instance !== null) {
      attachServiceBinding(instance);
    }
    return instance;
  } finally {
    constructing = previous;
  }
}

/** Called from the base class constructor; does nothing outside `constructWithBinding`. */
export function attachServiceBinding(instance: object): ServiceBinding | undefined {
  const binding = constructing ?? serviceBindingOf(instance);
  if (binding && !Object.prototype.hasOwnProperty.call(instance, BINDING)) {
    Object.defineProperty(instance, BINDING, { value: binding, enumerable: false });
  }
  return binding;
}

export function currentServiceBinding(): ServiceBinding | undefined {
  return constructing;
}

export function serviceBindingOf(instance: object): ServiceBinding | undefined {
  return (instance as Record<symbol, ServiceBinding | undefined>)[BINDING];
}
