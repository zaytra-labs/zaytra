import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it } from "@jest/globals";
import {
  Cache,
  CacheSession,
  DependencyScope,
  MemoryCacheStore,
  captureCacheEnvelope,
  iamTags,
  setCacheInstance,
} from "@zaytra/cache";
import { TransactionManager } from "@zaytra/service-runtime";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client } from "pg";
import type { Database } from "../infrastructure/db/database.js";
import { ProjectRepository } from "../repositories/project/ProjectRepository.js";

const id = "018f8f6d-7980-7000-9000-000000000011";
const organizationId = randomUUID();
const name = "test-shop";
const nameTag = iamTags.projectName(name);
const idTag = iamTags.project(id);
const settingsTag = iamTags.instance("settings");
const orgTag = iamTags.org(organizationId);
let cache: Cache;

beforeEach(() => {
  cache = setCacheInstance(
    new Cache(new MemoryCacheStore(), { mode: "on", namespace: randomUUID() }),
  );
});
afterEach(() => cache.close());

// Drizzle executes each SELECT against an in-memory client. Capture the scope
// at the read boundary, before any result is available to the repository.
function lookup(...responses: string[][][]) {
  const reads: string[][] = [];
  const client = Object.assign(new Client(), {
    async query() {
      reads.push(Array.from(DependencyScope.current()!.versions.keys()));
      const rows = responses.shift();
      if (!rows) {
        throw new Error("Unexpected project read");
      }
      return { rows };
    },
  });
  const db = drizzle(client) as Database;
  return { repository: new ProjectRepository(db, new TransactionManager(db)), reads };
}

it("SC-ik3p captures the slug before resolving the key and both dependencies before loading the identity", async () => {
  const { repository, reads } = lookup(
    [[id, organizationId]],
    [[id, organizationId, name, "Test shop"]],
  );
  const read = () =>
    CacheSession.run(() => captureCacheEnvelope(() => repository.findByName(name)));
  const first = await read();
  expect(first.result).toEqual({ id, organizationId, name, displayName: "Test shop" });
  expect(first.cache.complete).toBe(true);
  expect(first.cache.d.map(([tag]) => tag).sort()).toEqual(
    [nameTag, idTag, settingsTag, orgTag].sort(),
  );
  const hit = await read();
  expect(hit.result).toEqual(first.result);
  expect(hit.cache.d).toEqual(first.cache.d);
  expect(reads.map((tags) => tags.sort())).toEqual([
    [nameTag, settingsTag].sort(),
    [nameTag, idTag, settingsTag, orgTag].sort(),
  ]);
});

it("SC-w3e8 rejects an identity renamed between the key and identity reads", async () => {
  const { repository } = lookup(
    [[id, organizationId]],
    [[id, organizationId, "renamed", "New name"]],
  );
  await expect(CacheSession.run(() => repository.findByName(name))).resolves.toBeNull();
});

it("SC-ik3p covers misses and live active-only lookups with the canonical ID tag", async () => {
  const { repository, reads } = lookup([], [[id, organizationId, name, "Test shop"]]);
  const read = () =>
    CacheSession.run(() =>
      captureCacheEnvelope(() =>
        repository.findIdentityById({ id: id.toUpperCase(), organizationId, activeOnly: true }),
      ),
    );
  const miss = await read();
  expect(miss.result).toBeNull();
  expect(miss.cache.complete).toBe(true);
  expect(miss.cache.d.map(([tag]) => tag).sort()).toEqual([idTag, orgTag, settingsTag].sort());
  const found = await read();
  expect(found.result?.id).toBe(id);
  expect(found.cache.complete).toBe(true);
  expect(reads.map((tags) => tags.sort())).toEqual(
    Array(2).fill([idTag, orgTag, settingsTag].sort()),
  );
});
