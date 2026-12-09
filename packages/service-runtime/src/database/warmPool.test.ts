import { describe, expect, it, jest } from "@jest/globals";
import type { Pool } from "pg";
import { warmPool } from "./warmPool.js";

describe("warmPool", () => {
  it("holds ten distinct connections before returning them to the pool", async () => {
    let held = 0;
    let peak = 0;
    const connect = jest.fn(async () => {
      held++;
      peak = Math.max(peak, held);
      return { release: () => held-- };
    });
    await warmPool({ connect } as unknown as Pool, 10);
    expect(connect).toHaveBeenCalledTimes(10);
    expect(peak).toBe(10);
    expect(held).toBe(0);
  });

  it("returns acquired connections when another connection fails", async () => {
    const failure = new Error("Database unavailable");
    const release = jest.fn();
    let attempts = 0;
    const connect = async () => {
      if (++attempts === 2) {
        throw failure;
      }
      return { release };
    };
    await expect(warmPool({ connect } as unknown as Pool, 3)).rejects.toBe(failure);
    expect(release).toHaveBeenCalledTimes(2);
  });
});
