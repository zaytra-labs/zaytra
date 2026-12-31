import { checkpointFailure, restoreFailure } from "./transactionFailures.js";
import { workflowObservers, workflowMetadata } from "../lifecycle/WorkflowObservers.js";
import { DBOS } from "@dbos-inc/dbos-sdk";
import type { DrizzleDataSource, TransactionConfig } from "@dbos-inc/drizzle-datasource";
import { stepContextStorage } from "../step/StepExecutionContext.js";
import { TransactionalStepConfigurationError } from "./errors.js";

export interface TransactionManagerLike<TTransaction> {
  runWithExistingTransaction<TResult>(
    tx: TTransaction,
    fn: () => Promise<TResult>,
  ): Promise<TResult>;
}

export interface RunTransactionalStepOptions<TDatabase, TDataSourceDatabase = TDatabase> {
  readonly methodName: string;
  readonly name?: string;
  readonly isolationLevel?: TransactionConfig["isolationLevel"];
  readonly txManager: () => TransactionManagerLike<TDatabase>;
  readonly dataSource: () => DrizzleDataSource<TDataSourceDatabase>;
  readonly mapDatabase?: (database: TDataSourceDatabase) => TDatabase;
}

/**
 * Execute database-only work as a DBOS datasource transaction.
 *
 * The datasource owns transaction lifecycle, serialization retries and the
 * durable checkpoint. Errors must escape the callback so user writes roll
 * back and DBOS can persist the error checkpoint.
 */
export function runTransactionalStep<TDatabase, TResult, TDataSourceDatabase = TDatabase>(
  fn: () => Promise<TResult>,
  options: RunTransactionalStepOptions<TDatabase, TDataSourceDatabase>,
): Promise<TResult> {
  if (DBOS.workflowID === undefined || !DBOS.isInWorkflow()) {
    throw new TransactionalStepConfigurationError(
      `Transactional step "${options.name ?? options.methodName}" must be called directly from a DBOS workflow body`,
    );
  }

  const txManager = options.txManager();
  const dataSource = options.dataSource();

  if (typeof txManager?.runWithExistingTransaction !== "function") {
    throw new TransactionalStepConfigurationError(
      `Transactional step "${options.name ?? options.methodName}" resolved an invalid transaction manager`,
    );
  }

  if (typeof dataSource?.runTransaction !== "function") {
    throw new TransactionalStepConfigurationError(
      `Transactional step "${options.name ?? options.methodName}" resolved an invalid DBOS Drizzle datasource`,
    );
  }

  const name = options.name ?? options.methodName;
  const transactionOptions: TransactionConfig & { name: string } = {
    name,
    ...(options.isolationLevel !== undefined && {
      isolationLevel: options.isolationLevel,
    }),
  };

  const observers = workflowObservers();
  const finish = observers.begin({
    ...workflowMetadata(),
    boundary: "transactional-step",
    operation: name,
    phase: "durable",
  });
  let attempts = 0;
  // Keep validation synchronous, as before. The datasource may also throw synchronously.
  return (async () => {
    try {
      const result = await dataSource.runTransaction(
        () =>
          observers.run(
            {
              ...workflowMetadata(),
              boundary: "transactional-step",
              operation: name,
              phase: "attempt",
              attempt: ++attempts,
            },
            () =>
              txManager.runWithExistingTransaction(
                options.mapDatabase
                  ? options.mapDatabase(dataSource.client)
                  : (dataSource.client as TDataSourceDatabase & TDatabase),
                () => {
                  const controller = new AbortController();
                  return stepContextStorage.run({ signal: controller.signal }, async () => {
                    try {
                      return await fn();
                    } catch (error) {
                      throw checkpointFailure(error);
                    }
                  });
                },
              ),
          ),
        transactionOptions,
      );
      finish("success", attempts === 0 ? "replayed" : "committed");
      return result;
    } catch (error) {
      const failure = restoreFailure(error);
      finish("error", "unknown", failure);
      throw failure;
    }
  })();
}
