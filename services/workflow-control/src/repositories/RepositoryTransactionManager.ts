import { TransactionManager } from "@zaytra/service-runtime";
import type { Database } from "../infrastructure/db/database.js";

function retryable(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  if ("code" in error && (error.code === "40001" || error.code === "40P01")) {
    return true;
  }
  return "cause" in error && error.cause !== error && retryable(error.cause);
}

/** The whole own transaction is retried; an outer transaction is managed by its owner. */
export class RepositoryTransactionManager extends TransactionManager<Database> {
  override async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.isInTransaction()) {
      return super.run(work);
    }
    for (let attempt = 0; ; attempt++) {
      try {
        return await super.run(work);
      } catch (error) {
        if (attempt >= 2 || !retryable(error)) {
          throw error;
        }
      }
    }
  }
}
