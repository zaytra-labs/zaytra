import { randomUUID } from "node:crypto";
import { expect, it, jest } from "@jest/globals";
import { Cache, MemoryCacheStore, setCacheInstance } from "@zaytra/cache";
import { Loader } from "../loaders/Loader.js";
import type { Repository } from "../repositories/Repository.js";

it("SC-u9c5 rejects a foreign project key both before and after the shared cache is populated", async () => {
  const cache = setCacheInstance(
    new Cache(new MemoryCacheStore(), { mode: "on", namespace: randomUUID() }),
  );
  const key = { id: randomUUID(), organizationId: randomUUID() };
  const getByIds = jest.fn(async () => [key]);
  const repository = { project: { getByIds } } as unknown as Repository;
  const read = (scope?: string) => new Loader(repository, scope).project.load(key);
  try {
    await expect(read()).resolves.toBeNull();
    await expect(read(randomUUID())).resolves.toBeNull();
    expect(getByIds).not.toHaveBeenCalled();
    await expect(read(key.organizationId)).resolves.toEqual(key);
    await expect(read(randomUUID())).resolves.toBeNull();
    await expect(read()).resolves.toBeNull();
    await expect(read(key.organizationId)).resolves.toEqual(key);
    expect(getByIds).toHaveBeenCalledTimes(1);
  } finally {
    cache.close();
  }
});
