import { jest } from "@jest/globals";
import { Client } from "pg";

type Failure = { skip?: number; times?: number; details?: { code?: string; constraint?: string } };

/**
 * Record the SQL that reaches PostgreSQL. The statement that matches `failing`, after `skip`
 * earlier matches, fails instead of being sent, so the transaction around it rolls back.
 */
export async function statements<T>(
  work: () => Promise<T>,
  failing?: RegExp,
  { skip = 0, times = Infinity, details = {} }: Failure = {},
) {
  const texts: string[] = [];
  let failed = 0;
  let matches = 0;
  const send = Client.prototype.query as (...args: unknown[]) => unknown;
  const spy = jest.spyOn(Client.prototype, "query").mockImplementation(function (
    this: Client,
    ...args: unknown[]
  ) {
    const text = typeof args[0] === "string" ? args[0] : (args[0] as { text: string }).text;
    texts.push(text);
    const matched = failing?.test(text) === true && ++matches > skip && failed < times;
    if (!matched) {
      return send.apply(this, args);
    }
    failed++;
    const error = Object.assign(new Error("storage unavailable"), details);
    const callback = args.find((arg) => typeof arg === "function") as
      ((error: Error) => void) | undefined;
    if (callback) {
      setImmediate(callback, error);
      return undefined;
    }
    return Promise.reject(error);
  } as never);
  try {
    const [outcome] = await Promise.allSettled([work()]);
    if (failing && !failed) {
      const actual = outcome.status === "rejected" ? String(outcome.reason) : outcome.value;
      throw new Error("The failing statement was never sent: " + JSON.stringify(actual));
    }
    if (outcome.status === "rejected") {
      return { error: outcome.reason as Error, texts };
    }
    return { result: outcome.value, texts };
  } finally {
    spy.mockRestore();
  }
}

export const touched = (texts: string[], table: string) =>
  texts.filter((text) => text.includes(`"iam"."${table}"`) || text.includes(`iam.${table}`));
