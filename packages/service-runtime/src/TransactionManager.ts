import {
  ExecutionObservers,
  TagChanges,
  currentExecution,
  drizzleTagChangeWriter,
  runWithExecution,
  transactionWrote,
  type TagChangeRow,
  type TagChangeWriter,
  type ExecutionObserverOptions,
} from "@zaytra/workflow-runtime";
import { InvalidationScope, getCache, metric } from "@zaytra/cache";
import { runtimeExecutionExtensions } from "./extensions/execution.js";
import { AsyncLocalStorage } from "node:async_hooks";

// ============================================================================
// Decorators
// ============================================================================

/**
 * Symbol to access txManager from repository instance
 */
const TX_MANAGER_KEY = "txManager";

/**
 * @Transactional() - Decorator for write operations
 * Always wraps method execution in a transaction via txManager.run()
 * If already in transaction - reuses it
 */
export function Transactional(): MethodDecorator {
  return function (_target: object, _propertyKey: string | symbol, descriptor: PropertyDescriptor) {
    const originalMethod = descriptor.value;

    descriptor.value = async function (this: any, ...args: any[]) {
      const txManager = this[TX_MANAGER_KEY] as TransactionManager<any, any>;
      if (!txManager) {
        throw new Error(`@Executable requires '${TX_MANAGER_KEY}' property on class instance`);
      }

      return txManager.run(() => originalMethod.apply(this, args));
    };

    return descriptor;
  };
}

/**
 * @ReadOnly() - Decorator for read operations
 * Uses existing transaction if present, but does NOT start a new one
 * Method should use this.connection which returns tx or db automatically
 */
export function ReadOnly(): MethodDecorator {
  return function (_target: object, _propertyKey: string | symbol, descriptor: PropertyDescriptor) {
    const execute = descriptor.value;
    descriptor.value = function (
      this: { txManager?: TransactionManager<any, any> },
      ...args: unknown[]
    ) {
      const manager = this.txManager;
      return manager
        ? manager.runWithoutTransaction(() => execute.apply(this, args))
        : execute.apply(this, args);
    };
    return descriptor;
  };
}

/**
 * Store for active transaction in AsyncLocalStorage
 */
interface TransactionStore<TTx> {
  /** Active Drizzle transaction */
  tx: TTx;
  /** Nesting depth (for debugging) */
  depth: number;
}

/**
 * Interface for database that supports transactions
 */
export interface TransactionalDatabase<TTransaction> {
  transaction<T>(fn: (tx: TTransaction) => Promise<T>): Promise<T>;
}

export interface TransactionManagerOptions {
  /** Service that owns the transactions: `touch` accepts only tags with the `{service}:` prefix. */
  readonly service?: string;
  /** Version bump and journal row in the transaction; via Drizzle `execute` by default. */
  readonly tagChanges?: TagChangeWriter;
}

/**
 * Transaction Manager for DB transactions via AsyncLocalStorage
 *
 * Features:
 * - Automatic transaction creation on first run() call
 * - Reuses existing transaction for nested calls
 * - Isolates transaction context between manager instances
 * - Automatic ROLLBACK on error, COMMIT on success (handled by Drizzle)
 *
 * @template TDatabase - Database type (Drizzle instance)
 * @template TTransaction - Drizzle transaction type
 */
export class TransactionManager<
  TDatabase extends TransactionalDatabase<TTransaction>,
  TTransaction = TDatabase,
> {
  private readonly transactionStorage = new AsyncLocalStorage<TransactionStore<TTransaction>>();

  private observers: ExecutionObservers;
  readonly service?: string;
  private readonly tagChanges: TagChangeWriter;
  constructor(
    private readonly db: TDatabase,
    extensions: ExecutionObserverOptions = runtimeExecutionExtensions({
      service: "shared",
      boundary: "transaction",
    }),
    options: TransactionManagerOptions = {},
  ) {
    this.observers = new ExecutionObservers(extensions);
    this.service = options.service;
    this.tagChanges = options.tagChanges ?? drizzleTagChangeWriter;
  }

  /** Manager of the `service` service with default observation settings. */
  static forService<
    TDatabase extends TransactionalDatabase<TTransaction>,
    TTransaction = TDatabase,
  >(
    service: string,
    db: TDatabase,
    options: Omit<TransactionManagerOptions, "service"> = {},
  ): TransactionManager<TDatabase, TTransaction> {
    return new TransactionManager<TDatabase, TTransaction>(
      db,
      runtimeExecutionExtensions({ service, boundary: "transaction" }),
      { ...options, service },
    );
  }

  /**
   * Runs the body of an outer transaction with a tag store. The tag version bump and the
   * `cache.tag_changes` journal row are the last statement of the transaction, after the body and before commit; tag row
   * locks are held only until commit. The lease generation is remembered before the bump. A writing
   * transaction without tags is counted in `cache_write_without_tags_total` (diagnostics when
   * the cache is enabled).
   */
  private async withInvalidation<TResult>(
    tx: unknown,
    source: string,
    fn: () => Promise<TResult>,
  ): Promise<{ value: TResult; row?: TagChangeRow }> {
    const { value, tags } = await InvalidationScope.collect(fn, { service: this.service });
    if (tags.length) {
      const generation = getCache().lease.generation;
      const started = performance.now();
      const written = await this.tagChanges(tx, { tags });
      metric("cache_bump_duration_seconds", (performance.now() - started) / 1000);
      metric("cache_bump_tags", tags.length);
      return { value, row: { ...written, generation } };
    }
    if (getCache().options.mode !== "off") {
      try {
        if (await transactionWrote(tx)) {
          metric("cache_write_without_tags_total", 1, {
            service: this.service ?? "shared",
            source,
          });
        }
      } catch {
        /* diagnostics do not change the transaction outcome */
      }
    }
    return { value };
  }

  /** Composition-root configuration, before accepting work. */
  configureExtensions(extensions: ExecutionObserverOptions): void {
    this.observers = new ExecutionObservers(extensions);
  }

  /**
   * Get current transaction from AsyncLocalStorage
   * @returns Active transaction or null
   */
  getCurrent(): TTransaction | null {
    return this.transactionStorage.getStore()?.tx ?? null;
  }

  /**
   * Check if we are inside a transaction
   */
  isInTransaction(): boolean {
    return this.transactionStorage.getStore() !== undefined;
  }

  /**
   * Get current nesting depth (for debugging)
   * @returns Depth or 0 if not in transaction
   */
  getDepth(): number {
    return this.transactionStorage.getStore()?.depth ?? 0;
  }

  /**
   * Get active connection: transaction (if exists) or db
   * Used in repositories for query execution
   */
  getConnection(): TDatabase | TTransaction {
    const store = this.transactionStorage.getStore();
    if (store) {
      return store.tx;
    }
    return this.db;
  }

  /**
   * Execute function in a transaction
   *
   * Drizzle db.transaction() behavior:
   * - fn() completes successfully → automatic COMMIT
   * - fn() throws error          → automatic ROLLBACK
   *
   * Nested calls:
   * - If transaction already active — reuse it (no new transaction)
   * - If no transaction — create new one
   *
   * @param fn - Function to execute in transaction
   * @returns Result of function execution
   * @throws Rethrows error after ROLLBACK
   */
  async run<TResult>(fn: () => Promise<TResult>): Promise<TResult> {
    const existingStore = this.transactionStorage.getStore();

    // Already in transaction — reuse existing
    if (existingStore) {
      existingStore.depth++;
      try {
        return await fn();
      } finally {
        existingStore.depth--;
      }
    }

    // New transaction
    // Drizzle automatically:
    // - COMMIT on successful completion
    // - ROLLBACK on throw
    const source = currentExecution()?.operation ?? "transaction";
    let row: TagChangeRow | undefined;
    let commitStarted = 0;
    const finish = this.observers.begin({
      boundary: "transaction",
      operation: "transaction",
      phase: "durable",
    });
    let bodyFailed = false;
    let bodyError: unknown;
    try {
      const result = await this.db.transaction(async (tx) => {
        const store: TransactionStore<TTransaction> = {
          tx: tx as TTransaction,
          depth: 1,
        };

        return await runWithExecution(finish.event, () =>
          this.transactionStorage.run(store, async () => {
            try {
              const written = await this.withInvalidation(tx, source, fn);
              row = written.row;
              commitStarted = performance.now();
              return written.value;
            } catch (error) {
              bodyFailed = true;
              bodyError = error;
              throw error;
            }
          }),
        );
      });
      finish("success", "committed");
      // After commit: the edit's versions go to the process lease, the signal to the other processes.
      if (row) {
        metric("cache_commit_duration_seconds", (performance.now() - commitStarted) / 1000);
        TagChanges.committed([row]);
      }
      return result;
    } catch (error) {
      // A rejected COMMIT can have an ambiguous outcome. Do not claim rollback.
      finish("error", bodyFailed && error === bodyError ? "rolled-back" : "unknown", error);
      throw error;
    }
  }

  /**
   * Execute a function with a transaction whose lifecycle is owned externally.
   *
   * This is used by DBOS datasource transactions: DBOS opens and commits or
   * rolls back the transaction, while repositories continue to resolve the
   * active connection through this manager.
   *
   * The method never calls db.transaction(). Nested calls may reuse the exact
   * same transaction object, but replacing an active transaction is rejected.
   */
  async runWithExistingTransaction<TResult>(
    tx: TTransaction,
    fn: () => Promise<TResult>,
  ): Promise<TResult> {
    const existingStore = this.transactionStorage.getStore();

    if (existingStore) {
      if (existingStore.tx !== tx) {
        throw new Error("Cannot replace the active transaction with a different transaction");
      }

      existingStore.depth++;
      try {
        return await fn();
      } finally {
        existingStore.depth--;
      }
    }

    const store: TransactionStore<TTransaction> = {
      tx,
      depth: 1,
    };
    const source = currentExecution()?.operation ?? "transactional-step";

    return await this.transactionStorage.run(store, async () => {
      // DBOS commits the transaction: the bump and the journal row go into it together with the step
      // checkpoint, and `applyOwn` and the post-commit signal are performed by `@TransactionalStep`.
      const { value, row } = await this.withInvalidation(tx, source, fn);
      if (row) {
        TagChanges.record(row);
      }
      return value;
    });
  }

  /**
   * Execute function WITHOUT transaction (directly to db)
   * Used for read-only operations or when transaction is not needed
   */
  async runWithoutTransaction<TResult>(fn: () => Promise<TResult>): Promise<TResult> {
    return fn();
  }
}
