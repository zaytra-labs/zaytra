import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import {
  Cache,
  InvalidationScope,
  MemoryCacheStore,
  MemoryVersionStore,
  appsTags,
  getCache,
  setCacheInstance,
} from "@zaytra/cache";
import type { TransactionManager } from "@zaytra/service-runtime";
import type { AppInstallationRecord } from "../control-plane/types.js";
import type { Database } from "../infrastructure/db/database.js";
import { AppInstallationScopeRepository } from "../repositories/scope/AppInstallationScopeRepository.js";
import {
  installationContextById,
  installationContextByProjectApp,
  installationTags,
  readInstallationContext,
  toInstallationContextRecord,
  type AppInstallationContextRecord,
} from "./installationContextCache.js";

const installation = {
  id: "inst-1",
  appCode: "mailer",
  organizationId: "org-1",
  projectId: "project-1",
  status: "ACTIVE",
  installedVersion: "1.0.0",
  targetVersion: null,
  configuration: { sender: { name: "Shop" } },
} as unknown as AppInstallationRecord;

const record = (scopes: readonly string[] = ["notifications:send"]) =>
  toInstallationContextRecord(installation, scopes);

function bump(...tags: string[]) {
  const cache = getCache();
  cache.applyOwn((cache.versionStore as MemoryVersionStore).bump(tags), cache.lease.generation);
}

/** A Drizzle query chain: any call returns the chain itself, `await` yields `result`. */
function query(result: unknown): unknown {
  const chain: object = new Proxy(() => undefined, {
    get: (_target, property) =>
      property === "then"
        ? (resolve: (value: unknown) => void, reject: (error: unknown) => void) =>
            Promise.resolve(result).then(resolve, reject)
        : () => chain,
    apply: () => chain,
  });
  return chain;
}

function scopeRepository() {
  const writes: string[] = [];
  const db = {
    update: () => {
      writes.push("update");
      return query([]);
    },
    insert: () => {
      writes.push("insert");
      return query([]);
    },
    select: () =>
      query([
        { id: installation.id, projectId: installation.projectId, appCode: installation.appCode },
      ]),
  };
  const txManager = { getConnection: () => db } as unknown as TransactionManager<Database>;
  return {
    repository: new AppInstallationScopeRepository(db as unknown as Database, txManager),
    writes,
  };
}

describe("installation context cache", () => {
  const previousMode = process.env.APPS_INSTALLATION_CACHE_MODE;

  beforeEach(() => {
    delete process.env.APPS_INSTALLATION_CACHE_MODE;
    setCacheInstance(new Cache(new MemoryCacheStore(), { mode: "on", namespace: randomUUID() }));
  });

  afterEach(() => {
    if (previousMode === undefined) {
      delete process.env.APPS_INSTALLATION_CACHE_MODE;
    } else {
      process.env.APPS_INSTALLATION_CACHE_MODE = previousMode;
    }
  });

  it("tags an installation by id and by project and App", () => {
    expect(installationTags(installation)).toEqual([
      appsTags.installation("inst-1"),
      appsTags.projectApp("project-1:mailer"),
    ]);
  });

  it("keeps the cached record immutable", () => {
    const value = record();
    expect(Object.isFrozen(value)).toBe(true);
    expect(Object.isFrozen(value.configuration)).toBe(true);
    expect(Object.isFrozen(value.grantedScopes)).toBe(true);
  });

  it("answers from the cache until a write touches the installation tag", async () => {
    const load = jest.fn(async (): Promise<AppInstallationContextRecord | null> => record());
    const read = () =>
      readInstallationContext(installationContextById, "inst-1", load, { inTransaction: false });

    await read();
    await read();
    expect(load).toHaveBeenCalledTimes(1);

    bump(appsTags.installation("inst-1"));
    await read();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("drops the project and App entry when its tag changes", async () => {
    const load = jest.fn(async (): Promise<AppInstallationContextRecord | null> => record());
    const read = () =>
      readInstallationContext(
        installationContextByProjectApp,
        { projectId: "project-1", appCode: "mailer" },
        load,
        { inTransaction: false },
      );

    await read();
    await read();
    expect(load).toHaveBeenCalledTimes(1);

    bump(appsTags.projectApp("project-1:mailer"));
    await read();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("does not cache a missing installation", async () => {
    const load = jest.fn(async (): Promise<AppInstallationContextRecord | null> => null);
    const read = () =>
      readInstallationContext(installationContextById, "inst-1", load, { inTransaction: false });

    await read();
    await read();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("reads the database inside a transaction, for no-store and with the switch off", async () => {
    const load = jest.fn(async (): Promise<AppInstallationContextRecord | null> => record());

    await readInstallationContext(installationContextById, "inst-1", load, { inTransaction: true });
    await readInstallationContext(installationContextById, "inst-1", load, { inTransaction: true });
    await readInstallationContext(installationContextById, "inst-1", load, {
      inTransaction: false,
      cache: "no-store",
    });
    process.env.APPS_INSTALLATION_CACHE_MODE = "off";
    await readInstallationContext(installationContextById, "inst-1", load, {
      inTransaction: false,
    });
    await readInstallationContext(installationContextById, "inst-1", load, {
      inTransaction: false,
    });

    expect(load).toHaveBeenCalledTimes(5);
  });

  it("rejects an unknown value of the rollout switch", async () => {
    process.env.APPS_INSTALLATION_CACHE_MODE = "shadow";
    await expect(
      readInstallationContext(installationContextById, "inst-1", async () => record(), {
        inTransaction: false,
      }),
    ).rejects.toThrow("APPS_INSTALLATION_CACHE_MODE");
  });
});

describe("installation scope writes", () => {
  it("fail before writing outside a transaction that records tag versions", async () => {
    const { repository, writes } = scopeRepository();

    await expect(repository.replace("inst-1", ["notifications:send"])).rejects.toThrow(
      "CACHE_INVALIDATION_OUTSIDE_TRANSACTION",
    );
    await expect(repository.revokeAll("inst-1")).rejects.toThrow(
      "CACHE_INVALIDATION_OUTSIDE_TRANSACTION",
    );
    expect(writes).toEqual([]);
  });

  it("touch both context tags of the installation", async () => {
    const { repository } = scopeRepository();
    // `InvalidationScope.collect` order: tags are sorted.
    const expected = [appsTags.installation("inst-1"), appsTags.projectApp("project-1:mailer")];

    const replaced = await InvalidationScope.collect(
      () => repository.replace("inst-1", ["notifications:send"]),
      { service: "apps" },
    );
    const revoked = await InvalidationScope.collect(() => repository.revokeAll("inst-1"), {
      service: "apps",
    });

    expect(replaced.tags).toEqual(expected);
    expect(revoked.tags).toEqual(expected);
  });
});
