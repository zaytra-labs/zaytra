import type { Pool } from "pg";

/**
 * The pool listens for errors of idle connections only. A checked-out client needs its own handler:
 * otherwise a socket break during a transaction terminates the whole process via an unhandled error.
 * Query errors still reject their Promise; operations are not retried.
 */
export function observePoolErrors(pool: Pool, onError: (error: Error) => void): void {
  const reported = new WeakSet<Error>();
  const report = (error: Error) => {
    if (!reported.has(error)) {
      reported.add(error);
      onError(error);
    }
  };
  pool.on("error", report);
  pool.on("connect", (client) => client.on("error", report));
}
