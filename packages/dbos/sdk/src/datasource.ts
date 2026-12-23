import { functionIDGetIncrement, runWithDataSourceContext } from './context';
import { DBOS } from './dbos';
import { DBOSExecutor, OperationType } from './dbos-executor';
import {
  ensureDBOSIsLaunched,
  FunctionName,
  getTransactionalDataSource,
  registerFunctionWrapper,
  registerTransactionalDataSource,
  wrapDBOSFunctionAndRegister,
} from './decorators';
import { DBOSError, DBOSInvalidWorkflowTransitionError } from './error';
import { runWithTrace, SpanStatusCode } from './telemetry/traces';
import { SuperJSON } from 'superjson';

/**
 * This interface is to be used for implementers of transactional data sources
 *   This is what gets registered for the transaction control framework
 */
export interface DataSourceTransactionHandler {
  readonly name: string;

  /**
   * Will be called by DBOS during launch.
   * This may be a no-op if the DS is initialized before telling DBOS about the DS at all.
   */
  initialize(): Promise<void>;

  /**
   * Will be called by DBOS during attempt at clean shutdown (generally in testing scenarios).
   */
  destroy(): Promise<void>;

  /**
   * Invoke a transaction function
   */
  invokeTransactionFunction<This, Args extends unknown[], Return>(
    config: unknown,
    target: This,
    func: (this: This, ...args: Args) => Promise<Return>,
    ...args: Args
  ): Promise<Return>;
}

/**
 * This is the suggested interface guideline for presenting to the end user, but not
 *   strictly required.
 */
export interface DBOSDataSource<Config extends { name?: string }> {
  readonly name: string;

  /**
   * Run the code transactionally within this data source
   *   Implementers should strongly type the config
   * @param callback - Function to run within a transactional context
   * @param name - Step name to show in the system database, traces, etc.
   * @param config - Transaction configuration options
   */
  runTransaction<T>(callback: () => Promise<T>, config?: Config): Promise<T>;

  /**
   * Register function as DBOS transaction, to be called within the context
   *  of a transaction on this data source.
   *
   * Providing a static version of this functionality is optional.
   *
   * @param func - Function to wrap
   * @param config - Transaction settings, including function `name`
   * @param target - Class name, or class ctor/prototype
   * @returns Wrapped function, to be called instead of `func`
   */
  registerTransaction<This, Args extends unknown[], Return>(
    func: (this: This, ...args: Args) => Promise<Return>,
    config?: Config & FunctionName,
  ): (this: This, ...args: Args) => Promise<Return>;

  /**
   * Produce a Stage 2 method decorator
   * @param config - Configuration to apply to the decorated method
   */
  transaction(
    config?: Config,
  ): <This, Args extends unknown[], Return>(
    target: object,
    propertyKey: string,
    descriptor: TypedPropertyDescriptor<(this: This, ...args: Args) => Promise<Return>>,
  ) => TypedPropertyDescriptor<(this: This, ...args: Args) => Promise<Return>>;

  // In addition to the named methods above, there should also be a way to get the
  //  strongly-typed transaction client object:
  //   `static get client(): WhateverClient;`
  //   `get client(): WhateverClient;`

  // A way to initialize the internal schema used by the DS for transaction tracking
  //  This is only for testing, it should be documented how to create this entirely
  //  outside of DBOS.
  //   `async initializeDBOSSchema(): Promise<void>;`
  //  or, it can be static, such as:
  //   `static async initializeDBOSSchema(c: Config | Connection)`
}

/// Calling into DBOS

/**
 * This function is to be called by `DataSourceTransactionHandler` instances,
 *   with bits of user code to be run as transactions.
 * 1. The DS validates the type of config and provides the name
 * 2. The transaction will be started inside here, with a durable sysdb checkpoint.
 * 3. The DS will in turn be called upon to run the callback in a transaction context
 * @param callback - User callback function
 * @param funcName - Function name, for recording in system DB
 * @param options - Data source name and configuration
 * @returns the return from `callback`
 */
export async function runTransaction<T>(
  callback: () => Promise<T>,
  funcName: string,
  options: { dsName: string; config?: unknown },
) {
  ensureDBOSIsLaunched('transactions');
  const ds = getTransactionalDataSource(options.dsName);

  if (!DBOS.isWithinWorkflow()) {
    return await runWithDataSourceContext(0, async () => {
      return await ds.invokeTransactionFunction(options.config ?? {}, undefined, callback);
    });
  }
  if (!DBOS.isInWorkflow()) {
    throw new DBOSInvalidWorkflowTransitionError(
      `Invalid call to \`${funcName}\` inside a \`step\` or \`transaction\``,
    );
  }

  const callnum = functionIDGetIncrement();

  const tracer = DBOSExecutor.globalInstance!.tracer;
  const span = tracer.startSpan(
    funcName,
    {
      operationUUID: DBOS.workflowID,
      operationType: OperationType.TRANSACTION,
      operationName: funcName,
      authenticatedUser: DBOS.authenticatedUser,
      assumedRole: DBOS.assumedRole,
      authenticatedRoles: DBOS.authenticatedRoles,
    },
    DBOS.span,
  );

  try {
    const res = await runWithTrace(span, async () => {
      return await DBOSExecutor.globalInstance!.runInternalStep<T>(
        async () => {
          return await runWithDataSourceContext(callnum, async () => {
            return await ds.invokeTransactionFunction(options.config ?? {}, undefined, callback);
          });
        },
        funcName,
        // The isInWorkflow check above guarantees workflowID is set.
        DBOS.workflowID!,
        callnum,
      );
    });

    span.setStatus({ code: SpanStatusCode.OK });
    DBOSExecutor.globalInstance!.tracer.endSpan(span);
    return res;
  } catch (err) {
    const e = err as Error;
    span.setStatus({ code: SpanStatusCode.ERROR, message: e.message });
    DBOSExecutor.globalInstance!.tracer.endSpan(span);
    throw err;
  }
}

// Transaction wrapper
export function registerTransaction<This, Args extends unknown[], Return, Config extends FunctionName>(
  dsName: string,
  func: (this: This, ...args: Args) => Promise<Return>,
  config?: Config,
): (this: This, ...args: Args) => Promise<Return> {
  const funcName = config?.name ?? func.name;
  const reg = wrapDBOSFunctionAndRegister(config?.ctorOrProto, config?.className, funcName, funcName, func);

  const invokeWrapper = async function (this: This, ...rawArgs: Args): Promise<Return> {
    ensureDBOSIsLaunched('transactions');
    const ds = getTransactionalDataSource(dsName);
    const callFunc = reg.registeredFunction ?? reg.origFunction;

    if (!DBOS.isWithinWorkflow()) {
      return await runWithDataSourceContext(0, async () => {
        return await ds.invokeTransactionFunction(config, this, callFunc, ...rawArgs);
      });
    }

    if (DBOS.isInTransaction() || DBOS.isInStep()) {
      throw new DBOSInvalidWorkflowTransitionError(
        'Invalid call to a `transaction` function from within a `step` or `transaction`',
      );
    }

    const tracer = DBOSExecutor.globalInstance!.tracer;
    const span = tracer.startSpan(
      funcName,
      {
        operationUUID: DBOS.workflowID,
        operationType: OperationType.TRANSACTION,
        operationName: funcName,
        authenticatedUser: DBOS.authenticatedUser,
        assumedRole: DBOS.assumedRole,
        authenticatedRoles: DBOS.authenticatedRoles,
      },
      DBOS.span,
    );

    const callnum = functionIDGetIncrement();
    try {
      const res = await runWithTrace(span, async () => {
        return await DBOSExecutor.globalInstance!.runInternalStep<Return>(
          async () => {
            return await runWithDataSourceContext(callnum, async () => {
              return await ds.invokeTransactionFunction(config, this, callFunc, ...rawArgs);
            });
          },
          funcName,
          DBOS.workflowID!,
          callnum,
        );
      });
      span.setStatus({ code: SpanStatusCode.OK });
      DBOSExecutor.globalInstance!.tracer.endSpan(span);
      return res;
    } catch (err) {
      const e = err as Error;
      span.setStatus({ code: SpanStatusCode.ERROR, message: e.message });
      DBOSExecutor.globalInstance!.tracer.endSpan(span);
      throw err;
    }
  };

  registerFunctionWrapper(invokeWrapper, reg);

  Object.defineProperty(invokeWrapper, 'name', {
    value: funcName,
  });

  return invokeWrapper;
}

/**
 * Register a transactional data source, that helps DBOS provide
 *  transactional access to user databases
 * @param name - Registered name for the data source
 * @param ds - Transactional data source provider
 */
export function registerDataSource(ds: DataSourceTransactionHandler) {
  registerTransactionalDataSource(ds.name, ds);
}

/// Postgres helper routines

/** Isolation typically supported by application databases */
export const PGIsolationLevel = Object.freeze({
  ReadUncommitted: 'READ UNCOMMITTED',
  ReadCommitted: 'READ COMMITTED',
  RepeatableRead: 'REPEATABLE READ',
  Serializable: 'SERIALIZABLE',
} as const);

type ValuesOf<T> = T[keyof T];
export type PGIsolationLevel = ValuesOf<typeof PGIsolationLevel>;

/**
 * Configuration for Postgres-like transactions
 */
export interface PGTransactionConfig {
  /** Isolation level to request from underlying app database */
  isolationLevel?: PGIsolationLevel;
  /** If set, request read-only transaction from underlying app database */
  readOnly?: boolean;
}

/** Base error type, re-exported so data sources can raise DBOS-typed failures. */
export { DBOSError };

/**
 * Internal signal that a concurrent duplicate execution recorded this step's outcome first.
 * Data sources throw this from their completion insert so the user transaction rolls back
 * and the recorded outcome is replayed instead; it is never surfaced to user code.
 */
export class DBOSStepAlreadyRecordedError extends Error {
  constructor(workflowID: string, stepID: number) {
    super(`Step ${stepID} of workflow ${workflowID} was already recorded by a concurrent execution`);
    this.name = 'DBOSStepAlreadyRecordedError';
  }
}

// Scope the extra fields to transaction failures. The default SuperJSON Error
// codec drops SQLSTATE, which can turn a replayed lock timeout into a network retry.
const transactionErrors = new SuperJSON();
transactionErrors.allowErrorProps('code', 'retryable', 'details');

/**
 * The error that a transaction reports to its workflow, live and on replay.
 * Driver failures can be nested in DrizzleQueryError, whose message includes SQL and
 * parameters. Everything the workflow sees can reach its history, so keep only the
 * classification that the workflow needs.
 */
export function toTransactionError(error: unknown): unknown {
  const driver = getDriverFailure(error) ?? (hasQuery(error) ? {} : undefined);
  return driver ? Object.assign(new Error('Database transaction failed'), driver) : error;
}

export function serializeTransactionError(error: unknown): string {
  const failure = toTransactionError(error);
  return failure instanceof Error ? transactionErrors.stringify(failure) : SuperJSON.stringify(failure);
}

/**
 * Deliver a transaction outcome recorded by an earlier or concurrent execution.
 * Data sources share this between their pre-execution check and their conflict handler
 * so the two paths cannot drift apart.
 */
export function replayRecordedStep<Return>(recorded: { output?: string | null; error?: string | null }): Return {
  DBOS.span?.setAttribute('cached', true);
  // Discriminate on the value: a raw row carries both keys, with the unused one null.
  if (typeof recorded.error === 'string') {
    throw transactionErrors.parse(recorded.error);
  }
  return (recorded.output ? SuperJSON.parse(recorded.output) : null) as Return;
}

export interface CheckSchemaInstallationReturn {
  schema_exists: number;
  table_exists: number;
}

export function checkSchemaInstallationPG(schemaName: string = 'dbos'): string {
  return `
SELECT
  EXISTS (
    SELECT 1
    FROM information_schema.schemata
    WHERE schema_name = '${schemaName}'
  ) AS schema_exists,
  EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = '${schemaName}'
      AND table_name = 'transaction_completion'
  ) AS table_exists;
`;
}

export function createTransactionCompletionSchemaPG(schemaName: string = 'dbos'): string {
  return `CREATE SCHEMA IF NOT EXISTS "${schemaName}";`;
}

export function createTransactionCompletionTablePG(schemaName: string = 'dbos'): string {
  return `
  CREATE TABLE IF NOT EXISTS "${schemaName}".transaction_completion (
    workflow_id TEXT NOT NULL,
    function_num INT NOT NULL,
    output TEXT,
    error TEXT,
    created_at BIGINT NOT NULL DEFAULT (EXTRACT(EPOCH FROM now())*1000)::bigint,
    PRIMARY KEY (workflow_id, function_num)
  );
`;
}

const SQLSTATE_PATTERN = /^[0-9A-Z]{5}$/;

const CONNECTION_CODE =
  /^(ECONNRESET|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|EPIPE|CONNECTION_CLOSED|CONNECTION_ENDED|CONNECT_TIMEOUT)$/;

/** The driver reports a lost connection without a code. */
function getConnectionCode(message: unknown): string | undefined {
  if (typeof message !== 'string') return undefined;
  if (/^(Connection terminated|Client has encountered a connection error)/.test(message)) return 'CONNECTION_CLOSED';
  return message === 'Query read timeout' ? 'ETIMEDOUT' : undefined;
}

function hasQuery(error: unknown): boolean {
  for (let depth = 0, e = error; e && typeof e === 'object' && depth < 10; depth++) {
    if ('query' in e && 'params' in e) return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

function getDriverFailure(error: unknown): { code: string; retryable?: boolean } | undefined {
  let retryable: boolean | undefined;
  for (let depth = 0, e = error; e && typeof e === 'object' && depth < 10; depth++) {
    const current = e as { code?: unknown; cause?: unknown; message?: unknown; retryable?: unknown };
    if (typeof current.retryable === 'boolean') retryable ??= current.retryable;
    const code = current.code ?? getConnectionCode(current.message);
    if (typeof code === 'string') {
      // A five-letter application code such as STALE is not evidence of a driver failure.
      const pg = SQLSTATE_PATTERN.test(code) && (/\d/.test(code) || 'severity' in e);
      if (pg || CONNECTION_CODE.test(code)) {
        return retryable === undefined ? { code } : { code, retryable };
      }
    }
    e = current.cause;
  }
  return undefined;
}

export function isPGRetriableTransactionError(error: unknown): boolean {
  return getDriverFailure(error)?.code === '40001';
}

export function isPGKeyConflictError(error: unknown): boolean {
  return getDriverFailure(error)?.code === '23505';
}
