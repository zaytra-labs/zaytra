import { AsyncLocalStorage } from "node:async_hooks";
import { TagChanges } from "../cache/TagChanges.js";
import "reflect-metadata";
import type { DrizzleDataSource, TransactionConfig } from "@dbos-inc/drizzle-datasource";
import { getSagaContext } from "../saga/SagaExecutionContext.js";
import { hasCompensationMethod } from "../saga/compensation.js";
import { runTransactionalStep, type TransactionManagerLike } from "./runTransactionalStep.js";

export const TRANSACTIONAL_STEP_METADATA_KEY = Symbol.for("dbos:workflow:transactional-step");

const transactionalStepBody = new AsyncLocalStorage<true>();
/**
 * Body of a `@TransactionalStep`: errors must propagate out of it so that DBOS rolls back the
 * transaction and stores the checkpoint error.
 */
export function inTransactionalStep(): boolean {
  return transactionalStepBody.getStore() === true;
}

export interface TransactionalStepMetadata<
  TSelf = unknown,
  TDatabase = unknown,
  TDataSourceDatabase = TDatabase,
> {
  readonly name?: string;
  readonly isolationLevel?: TransactionConfig["isolationLevel"];
  readonly txManager: (self: TSelf) => TransactionManagerLike<TDatabase>;
  readonly dataSource: (self: TSelf) => DrizzleDataSource<TDataSourceDatabase>;
  readonly mapDatabase?: (database: TDataSourceDatabase) => TDatabase;
}

/**
 * Create a service-local decorator for DBOS datasource transactions.
 *
 * Transactional steps intentionally do not expose JavaScript timeouts,
 * application retry policies, read-only mode or non-critical failure values.
 * A matching compensation method must also use this decorator so compensation
 * preserves the atomic domain-write and DBOS-checkpoint boundary.
 */
export function createTransactionalStep<
  TSelf = unknown,
  TDatabase = unknown,
  TDataSourceDatabase = TDatabase,
>(metadata: TransactionalStepMetadata<TSelf, TDatabase, TDataSourceDatabase>): MethodDecorator {
  return function (
    target: object,
    propertyKey: string | symbol,
    descriptor: PropertyDescriptor,
  ): PropertyDescriptor {
    const originalMethod = descriptor.value as
      ((...args: unknown[]) => Promise<unknown>) | undefined;
    const methodName = typeof propertyKey === "symbol" ? propertyKey.toString() : propertyKey;
    const hasCompensation = hasCompensationMethod(target, methodName);

    if (typeof originalMethod !== "function") {
      throw new TransactionalStepDefinitionError(methodName);
    }

    Reflect.defineMetadata(TRANSACTIONAL_STEP_METADATA_KEY, metadata, target, propertyKey);

    descriptor.value = async function (...args: unknown[]) {
      const self = this as TSelf;

      freezeTransactionalStepInputs(args);

      // The transaction manager performs the bump and writes the journal row into the step
      // transaction; after commit the change versions go to the process lease and a signal is sent.
      // When a completed step is replayed, the other processes pick up the change from the journal.
      const { value, rows } = await TagChanges.capture(() =>
        runTransactionalStep(
          () => transactionalStepBody.run(true, () => originalMethod.apply(this, args)),
          {
            methodName,
            name: metadata.name,
            isolationLevel: metadata.isolationLevel,
            txManager: () => metadata.txManager(self),
            dataSource: () => metadata.dataSource(self),
            mapDatabase: metadata.mapDatabase,
          },
        ),
      );

      if (hasCompensation) {
        getSagaContext().recordStep(
          methodName,
          metadata.name ?? methodName,
          args,
          { name: metadata.name ?? methodName },
          "transactional-step",
        );
      }

      TagChanges.committed(rows);
      return value;
    };

    return descriptor;
  };
}

/**
 * Transactional-step inputs are workflow inputs, not mutable accumulators.
 * Freezing catches accidental mutation at the boundary during development and
 * tests; production relies on the same immutable TypeScript contract.
 */
function freezeTransactionalStepInputs(args: readonly unknown[]): void {
  if (process.env.NODE_ENV === "production") {
    return;
  }

  const seen = new WeakSet<object>();
  for (const arg of args) {
    deepFreeze(arg, seen);
  }
}

function deepFreeze(value: unknown, seen: WeakSet<object>): void {
  if (value === null || typeof value !== "object" || seen.has(value)) {
    return;
  }
  seen.add(value);

  for (const key of Reflect.ownKeys(value)) {
    deepFreeze(Reflect.get(value, key), seen);
  }
  Object.freeze(value);
}

class TransactionalStepDefinitionError extends TypeError {
  constructor(methodName: string) {
    super(`@TransactionalStep cannot decorate "${methodName}" because it is not a method`);
    this.name = "TransactionalStepDefinitionError";
  }
}
