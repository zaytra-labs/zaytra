import { EventEmitter } from "node:events";
import { describe, expect, it, jest } from "@jest/globals";
import { TransactionManager, consoleLogger } from "@zaytra/service-runtime";
import type { Pool, PoolConfig } from "pg";
import { createServiceDatabase } from "../database.js";
import { testConfig } from "./helpers.js";

function fakePool() {
  return Object.assign(new EventEmitter(), {
    end: jest.fn(async () => {}),
    query: jest.fn(),
  }) as unknown as Pool;
}

describe("service database ownership", () => {
  it("uses separate main/listener pools and the selected transaction manager for workflows", async () => {
    const configs: PoolConfig[] = [];
    const pools: Pool[] = [];
    const config = {
      ...testConfig(),
      workflows: {
        dbos_database_url: "postgres://local/dbos",
        workflow_control_database_pool_size: 7,
      },
    } as never;
    class Retrying extends TransactionManager<any, any> {}
    const database = createServiceDatabase({
      name: "control",
      config,
      logger: consoleLogger,
      options: {
        ref: "workflows",
        poolSize: ({ config }) => config.workflows!.workflow_control_database_pool_size,
        pools: { listener: { max: 2 } },
        transactionManager: Retrying,
      },
      createPool: (options) => {
        configs.push(options);
        const pool = fakePool();
        pools.push(pool);
        return pool;
      },
    });
    expect(configs.map(({ connectionString, max }) => ({ connectionString, max }))).toEqual([
      { connectionString: "postgres://local/dbos", max: 7 },
      { connectionString: "postgres://local/dbos", max: 2 },
    ]);
    expect(database.db.pools.main).toBe(pools[0]);
    expect(database.db.pools.listener).toBe(pools[1]);
    expect(database.txManager).toBeInstanceOf(Retrying);
    await database.close();
    await database.close();
    for (const pool of pools) {
      expect(pool.end).toHaveBeenCalledTimes(1);
    }
  });

  it("does not close the shared business pool", async () => {
    const shared = fakePool();
    const listener = fakePool();
    const database = createServiceDatabase({
      name: "demo",
      config: testConfig({
        demo: {
          db: {
            host: "localhost",
            port: 5432,
            user: "local",
            password: "local",
            database: "postgres",
          },
        },
      }),
      logger: consoleLogger,
      shared,
      options: { pools: { listener: { max: 2 } } },
      createPool: () => listener,
    });
    await database.close();
    expect(shared.end).not.toHaveBeenCalled();
    expect(listener.end).toHaveBeenCalledTimes(1);
  });

  it("rejects a missing workflows database instead of silently using the business pool", () => {
    expect(() =>
      createServiceDatabase({
        name: "demo",
        config: testConfig(),
        logger: consoleLogger,
        shared: fakePool(),
        options: { ref: "workflows" },
      }),
    ).toThrow("requires the workflows database");
  });
});
