import { EventEmitter } from "node:events";
import { describe, expect, it, jest } from "@jest/globals";
import type { Pool } from "pg";
import { observePoolErrors } from "./observePoolErrors.js";

describe("observePoolErrors", () => {
  it("handles errors of idle and checked-out connections without an unhandled error", () => {
    const pool = new EventEmitter();
    const onError = jest.fn();
    observePoolErrors(pool as unknown as Pool, onError);
    const client = new EventEmitter();
    pool.emit("connect", client);
    const broken = new Error("Connection terminated unexpectedly");

    expect(() => client.emit("error", broken)).not.toThrow();
    // The pool re-emits the idle connection error: it is logged once.
    pool.emit("error", broken, client);
    pool.emit("error", new Error("Idle connection failed"), client);

    expect(onError.mock.calls.map(([error]) => (error as Error).message)).toEqual([
      "Connection terminated unexpectedly",
      "Idle connection failed",
    ]);
  });
});
