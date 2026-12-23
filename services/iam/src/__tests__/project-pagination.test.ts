import { randomUUID } from "node:crypto";
import { expect, it, jest } from "@jest/globals";
import { getCache } from "@zaytra/cache";
import { TransactionManager } from "@zaytra/service-runtime";
import type { Database } from "../infrastructure/db/database.js";
import { InvalidCursorError } from "@zaytra/drizzle-query";
import { encode, type CursorParams } from "@zaytra/drizzle-query/cursor";
import {
  ProjectRepository,
  validateProjectRelayInput,
  validateProjectRelayScope,
} from "../repositories/project/ProjectRepository.js";

const position: CursorParams = {
  type: "iam.project",
  filtersHash: "another-scope",
  seek: [
    { field: "createdAt", direction: "asc", value: "2026-01-01T10:00:00.123456+00:00" },
    { field: "id", direction: "asc", value: randomUUID() },
  ],
};

it("SC-h5q1 SC-m5p8 checks cursor binding only after resolving the project scope", () => {
  const cursor = encode(position);
  for (const args of [
    { first: 100, after: cursor },
    { last: 100, before: cursor },
  ]) {
    expect(() => validateProjectRelayInput(args)).not.toThrow();
    expect(() => validateProjectRelayScope(randomUUID(), { kind: "none" }, args)).toThrow(
      InvalidCursorError,
    );
  }
});

it("SC-g9p2 SC-x8q6 rejects malformed project cursors before resolving the organization", () => {
  const [timestamp, id] = position.seek;
  for (const after of [
    Buffer.from(JSON.stringify({ ...position, seek: [null] })).toString("base64url"),
    encode({ ...position, type: "other" }),
    encode({ ...position, seek: [id, timestamp] }),
    encode({ ...position, seek: [{ ...timestamp, direction: "desc" }, id] }),
    encode({ ...position, seek: [{ ...timestamp, value: "invalid" }, id] }),
    encode({ ...position, seek: [timestamp, { ...id, value: "invalid" }] }),
  ]) {
    expect(() => validateProjectRelayInput({ first: 1, after })).toThrow(InvalidCursorError);
  }
});

it("SC-v5q8 returns a denied page without consulting the shared cache", async () => {
  const db = {} as Database;
  const repository = new ProjectRepository(db, new TransactionManager(db));
  const read = jest.spyOn(getCache(), "get");
  try {
    await expect(
      repository.getConnection(randomUUID(), { kind: "none" }, { first: 1 }),
    ).resolves.toEqual({
      edges: [],
      totalCount: 0,
      pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null },
    });
    expect(read).not.toHaveBeenCalled();
  } finally {
    read.mockRestore();
  }
});
