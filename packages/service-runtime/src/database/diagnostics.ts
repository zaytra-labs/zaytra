import { Logger } from "@nestjs/common";
import { Pool, type QueryResultRow } from "pg";

/** Dedicated read-only pool. No application connections, rows or SQL parameters are exported. */
export function createInfrastructureReader(url: string, timeoutMs: number) {
  const client = new Pool({
    connectionString: url,
    max: 1,
    connectionTimeoutMillis: timeoutMs,
    idleTimeoutMillis: 20_000,
    maxLifetimeSeconds: 60,
    application_name: "zaytra-infrastructure-reader",
    statement_timeout: timeoutMs,
    options: "-c default_transaction_read_only=on",
  });
  const logger = new Logger("InfrastructureReader");
  client.on("error", (error: Error) => {
    logger.error({ error }, "PostgreSQL infrastructure pool connection failed");
  });
  async function query<T extends QueryResultRow>(
    signal: AbortSignal,
    text: string,
    parameters: unknown[],
  ) {
    signal.throwIfAborted();
    // Cancelling the pool wait must not leave a connection checked out later in use.
    const connection = await new Promise<import("pg").PoolClient>((resolve, reject) => {
      const abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      void client.connect().then(
        (connection) => {
          signal.removeEventListener("abort", abort);
          if (signal.aborted) {
            connection.release(true);
            reject(signal.reason);
          } else {
            resolve(connection);
          }
        },
        (error: unknown) => {
          signal.removeEventListener("abort", abort);
          reject(error);
        },
      );
    });
    let released = false;
    const abort = () => {
      released = true;
      // pg does not support AbortSignal: we close the dedicated connection with the query.
      connection.release(true);
    };
    signal.addEventListener("abort", abort, { once: true });
    try {
      signal.throwIfAborted();
      const result = await connection.query<T>(text, parameters);
      signal.throwIfAborted();
      return result.rows;
    } catch (error) {
      signal.throwIfAborted();
      throw error;
    } finally {
      signal.removeEventListener("abort", abort);
      if (!released) {
        connection.release();
      }
    }
  }
  return {
    async queues(signal: AbortSignal, schema: string, queues: readonly string[]) {
      const names = [...new Set(queues)];
      if (names.length === 0) {
        return [];
      }
      const rows = await query<{ queue: string; depth: string; age: number }>(
        signal,
        workflowQueueSnapshotSql(schema),
        [names],
      );
      return rows.map((row) => ({
        queue: row.queue,
        depth: Number(row.depth),
        oldestAgeSeconds: Number(row.age),
      }));
    },
    close: () => client.end(),
  };
}

/** A separate aggregate query for each queue preserves the index constraint. */
export function workflowQueueSnapshotSql(schema: string): string {
  const table = `"${schema.replaceAll('"', '""')}".workflow_status`;
  return `SELECT requested.queue, snapshot.depth::text AS depth,
          GREATEST(0, (extract(epoch FROM statement_timestamp()) * 1000 - snapshot.oldest) / 1000)::double precision AS age
         FROM unnest($1::text[]) AS requested(queue)
         CROSS JOIN LATERAL (
           SELECT count(*) AS depth, min(created_at) AS oldest
           FROM ${table}
           WHERE queue_name = requested.queue AND queue_name = ANY($1::text[])
             AND status = 'ENQUEUED'
         ) snapshot
         WHERE snapshot.depth > 0`;
}
