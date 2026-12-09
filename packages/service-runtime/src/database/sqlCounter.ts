import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Per-operation SQL counter (plan stage 0).
 *
 * A counter is entered for one unit of work (a GraphQL HTTP request, a test operation) and
 * collects every SQL statement issued through an instrumented client in that async context. It is
 * a diagnostic tool: instrumentation is installed only when `ZAYTRA_SQL_COUNTER` is set, and it
 * is not meant to stay on permanently on stage.
 */

export const SQL_COUNTER_ENV = "ZAYTRA_SQL_COUNTER";
export const SQL_COUNT_HEADER = "x-zaytra-sql-count";

export interface SqlSourceStats {
  count: number;
  rows: number;
  bytes: number;
  /** Sum of statement durations, including the wait for a pool connection. */
  durationMs: number;
  maxMs: number;
}

export interface SqlCounterSnapshot {
  readonly label: string;
  readonly count: number;
  readonly rows: number;
  readonly bytes: number;
  /** Sum of statement durations; exceeds `activeMs` when statements run in parallel. */
  readonly durationMs: number;
  /** Time with at least one statement in flight. */
  readonly activeMs: number;
  readonly maxMs: number;
  /** Statement count per source label, most frequent first. */
  readonly sources: readonly (SqlSourceStats & { source: string })[];
}

export class SqlCounter {
  count = 0;
  rows = 0;
  bytes = 0;
  durationMs = 0;
  activeMs = 0;
  maxMs = 0;
  readonly sources = new Map<string, SqlSourceStats>();
  private inFlight = 0;
  private activeSince = 0;

  constructor(public label: string) {}

  record(text: string): (result: unknown) => void {
    this.count += 1;
    const source = sqlSourceLabel(text);
    let stats = this.sources.get(source);
    if (!stats) {
      stats = { count: 0, rows: 0, bytes: 0, durationMs: 0, maxMs: 0 };
      this.sources.set(source, stats);
    }
    stats.count += 1;
    const sourceStats = stats;
    const startedAt = performance.now();
    if (this.inFlight++ === 0) {
      this.activeSince = startedAt;
    }
    return (result) => {
      const finishedAt = performance.now();
      const duration = finishedAt - startedAt;
      this.durationMs += duration;
      this.maxMs = Math.max(this.maxMs, duration);
      sourceStats.durationMs += duration;
      sourceStats.maxMs = Math.max(sourceStats.maxMs, duration);
      if (--this.inFlight === 0) {
        this.activeMs += finishedAt - this.activeSince;
      }
      const { rows, bytes } = measureResult(result);
      this.rows += rows;
      this.bytes += bytes;
      sourceStats.rows += rows;
      sourceStats.bytes += bytes;
    };
  }

  /** Statements whose source label starts with the prefix, e.g. `apps:`. */
  countBySourcePrefix(prefix: string): number {
    let count = 0;
    for (const [source, stats] of this.sources) {
      if (source.startsWith(prefix)) {
        count += stats.count;
      }
    }
    return count;
  }

  snapshot(): SqlCounterSnapshot {
    return {
      label: this.label,
      count: this.count,
      rows: this.rows,
      bytes: this.bytes,
      durationMs: roundMs(this.durationMs),
      activeMs: roundMs(this.activeMs),
      maxMs: roundMs(this.maxMs),
      sources: [...this.sources]
        .map(([source, stats]) => ({
          source,
          ...stats,
          durationMs: roundMs(stats.durationMs),
          maxMs: roundMs(stats.maxMs),
        }))
        .sort((left, right) => right.count - left.count),
    };
  }
}

const storage = new AsyncLocalStorage<SqlCounter>();

function roundMs(value: number): number {
  return Math.round(value * 10) / 10;
}

export function isSqlCounterEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const value = env[SQL_COUNTER_ENV]?.trim().toLowerCase();
  return !!value && value !== "0" && value !== "false" && value !== "off";
}

/**
 * Whether `x-zaytra-sql-count` may be sent. Statement counts describe the backend to whoever reads
 * the response, so a production process only logs them.
 */
export function isSqlCountHeaderEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return isSqlCounterEnabled(env) && env.NODE_ENV !== "production";
}

/** The counter of the current async context, if any. */
export function currentSqlCounter(): SqlCounter | undefined {
  return storage.getStore();
}

/** Runs `fn` with a new counter and returns its result together with the counter. */
export async function withSqlCounter<T>(
  label: string,
  fn: () => T | Promise<T>,
): Promise<{ result: T; counter: SqlCounter }> {
  const counter = new SqlCounter(label);
  const result = await storage.run(counter, fn);
  return { result, counter };
}

/** Runs a callback inside an existing counter (used by server hooks that span callbacks). */
export function runInSqlCounter<T>(counter: SqlCounter, fn: () => T): T {
  return storage.run(counter, fn);
}

/**
 * Source label of a statement: a leading SQL comment (`/* apps:installations *\/ SELECT ...`) when
 * present, otherwise the verb and the first table, e.g. `select "apps"."installations"`.
 */
export function sqlSourceLabel(text: string): string {
  const comment = /^\s*\/\*\s*([^*]+?)\s*\*\//.exec(text);
  if (comment) {
    return comment[1];
  }
  const verb = /^\s*(\w+)/.exec(text)?.[1]?.toLowerCase() ?? "sql";
  const table = /\b(?:from|into|update|join)\s+((?:"[^"]+"|\w+)(?:\.(?:"[^"]+"|\w+))?)/i.exec(
    text,
  )?.[1];
  return table ? `${verb} ${table}` : verb;
}

function queryText(args: readonly unknown[]): string {
  const first = args[0];
  if (typeof first === "string") {
    return first;
  }
  const text = (first as { text?: unknown } | null)?.text;
  return typeof text === "string" ? text : "";
}

function measureResult(result: unknown): { rows: number; bytes: number } {
  const results = Array.isArray(result) ? result : [result];
  let rows = 0;
  let bytes = 0;
  for (const item of results) {
    const itemRows = (item as { rows?: unknown } | null)?.rows;
    if (Array.isArray(itemRows)) {
      rows += itemRows.length;
      try {
        // Approximate: the size of the decoded rows, not of the wire protocol frames.
        bytes += Buffer.byteLength(JSON.stringify(itemRows));
      } catch {
        // BigInt or circular values: count rows only.
      }
    }
  }
  return { rows, bytes };
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    value !== null &&
    (typeof value === "object" || typeof value === "function") &&
    typeof (value as PromiseLike<unknown>).then === "function"
  );
}

type QueryFn = (...args: unknown[]) => unknown;

function countedQuery(original: QueryFn): QueryFn {
  return function (this: unknown, ...args: unknown[]) {
    const counter = storage.getStore();
    if (!counter) {
      return Reflect.apply(original, this, args);
    }
    const finish = counter.record(queryText(args));
    const result = Reflect.apply(original, this, args);
    if (isThenable(result)) {
      // Observe without changing the promise the caller receives.
      result.then(finish, () => finish(undefined));
    }
    return result;
  };
}

const instrumentedClients = new WeakSet<object>();

/**
 * Counts statements of a client with `query` (node-postgres client, PGlite) and, when present,
 * `exec` and `transaction` (PGlite). Idempotent. Statements are attributed to the counter of the
 * caller's async context.
 */
export function instrumentSqlClient<T extends object>(client: T): T {
  if (instrumentedClients.has(client)) {
    return client;
  }
  instrumentedClients.add(client);
  const target = client as Record<string, unknown>;
  for (const method of ["query", "exec"] as const) {
    const original = target[method];
    if (typeof original === "function") {
      target[method] = countedQuery(original as QueryFn);
    }
  }
  const transaction = target.transaction;
  if (typeof transaction === "function") {
    target.transaction = function (this: unknown, fn: unknown, ...rest: unknown[]) {
      const wrapped =
        typeof fn === "function"
          ? (tx: object, ...txArgs: unknown[]) =>
              (fn as (...args: unknown[]) => unknown)(instrumentSqlClient(tx), ...txArgs)
          : fn;
      return Reflect.apply(transaction as QueryFn, this, [wrapped, ...rest]);
    };
  }
  return client;
}

interface PoolLike {
  query: QueryFn;
  connect: QueryFn;
}

interface CheckedOutClient {
  query: QueryFn;
  release: QueryFn;
}

/**
 * Counts statements of a node-postgres pool.
 *
 * `pool.query` is counted at the call site, where the caller's async context is intact.
 * `pool.connect()` without a callback (explicit checkout, Drizzle transactions) counts the
 * client's statements until `release()`. The callback form of `connect` is what `pool.query` uses
 * internally, so it is left alone to avoid counting a statement twice.
 */
export function instrumentPgPool<T extends object>(pool: T): T {
  if (instrumentedClients.has(pool)) {
    return pool;
  }
  instrumentedClients.add(pool);
  const target = pool as unknown as PoolLike;
  target.query = countedQuery(target.query);
  const connect = target.connect;
  target.connect = function (this: unknown, ...args: unknown[]) {
    if (typeof args[0] === "function") {
      return Reflect.apply(connect, this, args);
    }
    const pending = Reflect.apply(connect, this, args) as Promise<CheckedOutClient>;
    return pending.then((client) => countCheckout(client));
  };
  return pool;
}

function countCheckout(client: CheckedOutClient): CheckedOutClient {
  const hadOwnQuery = Object.prototype.hasOwnProperty.call(client, "query");
  const hadOwnRelease = Object.prototype.hasOwnProperty.call(client, "release");
  const originalQuery = client.query;
  const originalRelease = client.release;
  client.query = countedQuery(originalQuery);
  client.release = function (this: unknown, ...args: unknown[]) {
    if (hadOwnQuery) {
      client.query = originalQuery;
    } else {
      delete (client as Partial<CheckedOutClient>).query;
    }
    if (hadOwnRelease) {
      client.release = originalRelease;
    } else {
      delete (client as Partial<CheckedOutClient>).release;
    }
    return Reflect.apply(originalRelease, this, args);
  };
  return client;
}

interface CounterRequest {
  body?: unknown;
  url?: string;
  sqlCounter?: SqlCounter;
  sqlCounterOwner?: boolean;
  sqlCounterStartedAt?: number;
}

interface CounterReply {
  header(name: string, value: string): unknown;
}

interface CounterServer {
  addHook(name: string, hook: (...args: any[]) => unknown): unknown;
}

/** GraphQL operation name of a request body, if it carries one. */
export function graphqlOperationName(body: unknown): string | undefined {
  if (!body || typeof body !== "object") {
    return undefined;
  }
  const { operationName, query } = body as { operationName?: unknown; query?: unknown };
  if (typeof operationName === "string" && operationName) {
    return operationName;
  }
  if (typeof query === "string") {
    return /\b(?:query|mutation|subscription)\s+(\w+)/.exec(query)?.[1];
  }
  return undefined;
}

/**
 * Fastify extension: one counter per HTTP request, labelled with the GraphQL operation name.
 *
 * The counter is entered in `onRequest` and re-entered after body parsing and before the handler,
 * because Fastify may resume those steps outside the original async context. A request that
 * arrives inside an existing counter (an internal hop of the same operation) keeps that counter.
 * On response the counter is logged and, unless `header` is false, its total is sent in
 * `x-zaytra-sql-count`.
 */
export function createSqlCounterServerExtension(options: {
  service: string;
  log?: (
    snapshot: SqlCounterSnapshot & { service: string; url?: string; requestMs?: number },
  ) => void;
  /** Send the total in `x-zaytra-sql-count` (default true). */
  header?: boolean;
}) {
  const sendHeader = options.header ?? true;
  return (server: CounterServer) => {
    server.addHook("onRequest", (request: CounterRequest, _reply: unknown, done: () => void) => {
      const outer = storage.getStore();
      const counter = outer ?? new SqlCounter(request.url ?? "request");
      request.sqlCounter = counter;
      request.sqlCounterOwner = !outer;
      request.sqlCounterStartedAt = performance.now();
      storage.run(counter, done);
    });
    for (const hook of ["preValidation", "preHandler"]) {
      server.addHook(hook, (request: CounterRequest, _reply: unknown, done: () => void) => {
        const counter = request.sqlCounter;
        if (!counter) {
          done();
          return;
        }
        if (request.sqlCounterOwner) {
          counter.label = graphqlOperationName(request.body) ?? counter.label;
        }
        storage.run(counter, done);
      });
    }
    if (sendHeader) {
      server.addHook(
        "onSend",
        (
          request: CounterRequest,
          reply: CounterReply,
          payload: unknown,
          done: (error: null, payload: unknown) => void,
        ) => {
          if (request.sqlCounter) {
            reply.header(SQL_COUNT_HEADER, String(request.sqlCounter.count));
          }
          done(null, payload);
        },
      );
    }
    server.addHook("onResponse", (request: CounterRequest, _reply: unknown, done: () => void) => {
      const counter = request.sqlCounter;
      if (counter && request.sqlCounterOwner && counter.count > 0) {
        options.log?.({
          service: options.service,
          url: request.url,
          ...counter.snapshot(),
          requestMs: roundMs(performance.now() - request.sqlCounterStartedAt!),
        });
      }
      done();
    });
  };
}
