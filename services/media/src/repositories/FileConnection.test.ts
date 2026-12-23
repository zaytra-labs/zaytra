import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, test } from "vitest";
import { drizzle } from "drizzle-orm/pglite";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { FileOrderField } from "../api/graphql-admin/generated/types.js";
import { FileRepository, type FileRelayInput } from "./FileRepository.js";

const id = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");

/** Two active files of a project next to files that its library must not show. */
async function library(client: PGlite) {
  const queries: string[] = [];
  const db = drizzle(client, { logger: { logQuery: (query) => queries.push(query) } });
  const files = new FileRepository(db as never, { getConnection: () => db } as never);
  await client.exec(`CREATE SCHEMA media;
   CREATE TABLE media.files(id uuid PRIMARY KEY,asset_group_id uuid, provider text, mime_type text,
     ext text, size_bytes bigint,original_name text,width int,height int,duration_ms int,
     media_type text,processing_status text,is_processed boolean, created_at timestamptz,
     updated_at timestamptz, deleted_at timestamptz, meta jsonb);
   CREATE TABLE media.asset_groups(id uuid PRIMARY KEY,owner_type text,owner_id text);
   CREATE TABLE media.file_back_refs(file_id uuid);
   INSERT INTO media.asset_groups VALUES ('${id(10)}','project','shop'),('${id(11)}','project','other');
   INSERT INTO media.files VALUES
    ('${id(1)}','${id(10)}','S3','image/gif','gif',10,'a',1,1,1,'IMAGE','PENDING',false,'2026-01-01','2026-01-01',NULL,NULL),
    ('${id(2)}','${id(10)}','URL','video/mp4','mp4',20,'b',2,2,2,'VIDEO','READY',true,'2026-01-02','2026-01-02',NULL,NULL);
   INSERT INTO media.files(id,asset_group_id,deleted_at,meta) VALUES
    ('${id(3)}','${id(10)}',now(),NULL),
    ('${id(4)}','${id(10)}',NULL,'{"appPrivate":true}'),
    ('${id(5)}','${id(10)}',NULL,'{"privateEvidence":true}'),
    ('${id(6)}','${id(11)}',NULL,NULL);
   ALTER TABLE media.asset_groups ADD COLUMN closing boolean DEFAULT false, ADD COLUMN organization_id uuid DEFAULT '${id(12)}';
   ALTER TABLE media.files ADD COLUMN access text DEFAULT 'PUBLIC', ADD COLUMN origin text DEFAULT 'UPLOAD';
   UPDATE media.files SET access='PRIVATE',meta=NULL WHERE id IN ('${id(4)}','${id(5)}');
   UPDATE media.files SET meta='{"access":"PRIVATE"}' WHERE id='${id(1)}';
   INSERT INTO media.files (id,asset_group_id,origin) VALUES ('${id(7)}','${id(10)}','DERIVED');
   INSERT INTO media.file_back_refs VALUES ('${id(2)}');`);
  for (const migration of [
    "9001_relation_filters__file_usage",
    "9002_relation_filters__library_visibility",
  ]) {
    await client.exec(
      readFileSync(
        new URL(
          "../../migrations/domains/9000_relation_filters/" + migration + ".sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
  }
  const read = (input: Partial<FileRelayInput>) =>
    files.getConnection({ ownerId: "shop", organizationId: id(12), ...input });
  return { files, queries, read };
}

test("SC-r1x6 SC-t2v6 SC-e1p6 file filters, order and cursor scope reflect the project library", async () => {
  const client = new PGlite();
  try {
    const { read } = await library(client);
    const b: Record<FileOrderField, string | number | boolean> = {
      id: encodeGlobalIdByType(id(2), GlobalIdEntity.File),
      provider: "URL",
      mimeType: "video/mp4",
      ext: "mp4",
      sizeBytes: 20,
      originalName: "b",
      width: 2,
      height: 2,
      durationMs: 2,
      mediaType: "VIDEO",
      processingStatus: "READY",
      isProcessed: true,
      createdAt: "2026-01-02T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
    };
    for (const field of Object.values(FileOrderField)) {
      const filtered = await read({ first: 2, where: { [field]: { _eq: b[field] } } });
      expect(filtered.totalCount).toBe(1);
      expect(filtered.edges.map((e) => e.nodeId)).toEqual([id(2)]);
      const orderBy = [{ field, direction: "asc" as const }];
      const first = await read({ first: 1, orderBy });
      expect(first.edges[0]?.nodeId).toBe(id(1));
      const next = await read({ first: 1, after: first.pageInfo.endCursor, orderBy });
      expect(next.edges[0]?.nodeId).toBe(id(2));
      const previous = await read({ last: 1, before: next.pageInfo.startCursor, orderBy });
      expect(previous.edges).toEqual(first.edges);
      expect(
        (await read({ first: 1, orderBy: [{ field, direction: "desc" }] })).edges[0]?.nodeId,
      ).toBe(id(2));
    }
    await client.exec("UPDATE media.files SET created_at='2026-02-01'");
    const first = await read({ first: 1, orderBy: [] });
    const after = first.pageInfo.endCursor!;
    expect(first).toMatchObject({ totalCount: 2, edges: [{ nodeId: id(2) }] });
    const second = await read({ first: 1, after, orderBy: null });
    expect(second).toMatchObject({ edges: [{ nodeId: id(1) }], totalCount: 2 });
    const end = await read({ first: 1, after: second.pageInfo.endCursor });
    expect(end).toMatchObject({
      edges: [],
      totalCount: 2,
      pageInfo: { startCursor: null, endCursor: null },
    });
    expect((await read({ first: 5, state: "DELETED" })).edges.map((e) => e.nodeId)).toEqual([
      id(3),
    ]);
    expect((await read({ first: 5, state: "ALL" })).totalCount).toBe(3);
    expect(
      (await read({ first: 1, where: { usage: { count: { _eq: 0 } } } })).edges[0]?.nodeId,
    ).toBe(id(1));
    for (const changed of [
      { ownerId: "other" },
      { ownerId: "empty" },
      { where: { width: { _eq: 2 } } },
      { state: "DELETED" as const },
    ]) {
      await expect(read({ first: 1, after, ...changed })).rejects.toThrow();
    }
    await expect(read({ ownerId: "empty" })).rejects.toThrow();
    await expect(read({ first: 101 })).rejects.toMatchObject({
      extensions: { code: "PAGE_SIZE_TOO_LARGE" },
    });
  } finally {
    await client.close();
  }
}, 60000);

type Library = Awaited<ReturnType<typeof library>> & {
  /** Adds an active file of the project; the name and size take SQL literals. */
  add(n: number, name: string, createdAt: string, size?: string): Promise<unknown>;
  sql(statement: string): Promise<unknown>;
};
function withLibrary(work: (library: Library) => Promise<void>) {
  return async () => {
    const client = new PGlite();
    try {
      const opened = await library(client);
      const sql = (statement: string) => client.exec(statement);
      const add = (n: number, name: string, createdAt: string, size = "1") =>
        sql(`INSERT INTO media.files(id,asset_group_id,original_name,created_at,size_bytes)
          VALUES ('${id(n)}','${id(10)}',${name},'${createdAt}',${size})`);
      await work({ ...opened, sql, add });
    } finally {
      await client.close();
    }
  };
}
const ids = (page: { edges: { nodeId: string }[] }) => page.edges.map((edge) => edge.nodeId);
const asc = (field: FileOrderField) => ({ field, direction: "asc" as const });
const desc = (field: FileOrderField) => ({ field, direction: "desc" as const });

test(
  "SC-h5u8 a filter without matches returns the empty connection",
  withLibrary(async ({ read }) => {
    expect(await read({ first: 5, where: { width: { _eq: 99 } } })).toEqual({
      edges: [],
      totalCount: 0,
      pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null },
    });
  }),
  60000,
);

test(
  "SC-j3t2 a corrupted or foreign global ID fails before any SQL",
  withLibrary(async ({ read, queries }) => {
    const foreign = encodeGlobalIdByType(id(2), GlobalIdEntity.Bucket);
    for (const invalid of ["corrupted", id(2), foreign]) {
      for (const where of [{ id: { _eq: invalid } }, { _or: [{ id: { _in: [invalid] } }] }]) {
        await expect(read({ first: 1, where })).rejects.toMatchObject({
          extensions: { code: "BAD_USER_INPUT" },
        });
      }
    }
    expect(queries).toEqual([]);
  }),
  60000,
);

test(
  "SC-fl48 a library page without an organization fails before any SQL",
  withLibrary(async ({ files, queries }) => {
    await expect(files.getConnection({ ownerId: "shop", first: 1 })).rejects.toThrow(
      "MEDIA_OWNER_MISMATCH",
    );
    expect(queries).toEqual([]);
  }),
  60000,
);

test(
  "SC-p9a4 a filter by a foreign asset group cannot replace the project scope",
  withLibrary(async ({ read }) => {
    const foreign = { assetGroupId: { _eq: id(11) } } as FileRelayInput["where"];
    const page = await read({ first: 5, state: "ALL", where: foreign });
    expect(page).toMatchObject({ edges: [], totalCount: 0 });
    const own = { assetGroupId: { _eq: id(10) } } as FileRelayInput["where"];
    const either = { _or: [foreign, own] } as FileRelayInput["where"];
    expect(ids(await read({ first: 5, where: either }))).toEqual([id(2), id(1)]);
  }),
  60000,
);

test(
  "SC-n6b4 several sort fields apply in order and end with the ID",
  withLibrary(async (library) => {
    const { read, add } = library;
    await add(20, "'b'", "2026-03-01");
    await add(21, "'a'", "2026-03-01");
    await add(23, "'b'", "2026-03-01");
    await add(22, "'b'", "2026-03-01");
    const orderBy = [desc(FileOrderField.CreatedAt), asc(FileOrderField.OriginalName)];
    const expected = [21, 20, 22, 23, 2, 1].map(id);
    expect(ids(await read({ first: 10, orderBy }))).toEqual(expected);
    const paged: string[] = [];
    let after: string | null = null;
    do {
      const page = await read({ first: 1, after, orderBy });
      paged.push(...ids(page));
      after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
    } while (after);
    expect(paged).toEqual(expected);
  }),
  60000,
);

test(
  "SC-w3g7 the next page follows the keyset of the current set",
  withLibrary(async (library) => {
    const { read, add, sql } = library;
    for (const n of [20, 21, 22, 23]) {
      await add(n, "'n'", `2026-03-${n}`);
    }
    const first = await read({ first: 2 });
    expect(ids(first)).toEqual([23, 22].map(id));
    await add(30, "'new'", "2026-03-20T12:00:00Z");
    await add(31, "'newest'", "2026-04-01");
    await sql(`UPDATE media.files SET deleted_at=now() WHERE id='${id(21)}'`);
    const next = await read({ first: 3, after: first.pageInfo.endCursor });
    expect(ids(next)).toEqual([30, 20, 2].map(id));
  }),
  60000,
);

test(
  "SC-r6y2 a moved file does not disturb files with unchanged keys",
  withLibrary(async (library) => {
    const { read, add, sql } = library;
    await sql(`UPDATE media.files SET original_name=NULL WHERE asset_group_id='${id(10)}'`);
    for (const [n, name] of [
      [20, "b"],
      [21, "c"],
      [22, "d"],
      [23, "e"],
    ] as const) {
      await add(n, `'${name}'`, "2026-03-01");
    }
    const orderBy = [asc(FileOrderField.OriginalName)];
    const where = { originalName: { _isNot: null } } as FileRelayInput["where"];
    const first = await read({ first: 2, orderBy, where });
    expect(ids(first)).toEqual([20, 21].map(id));
    const after = first.pageInfo.endCursor;
    // One file moves behind the cursor and one moves ahead of it; the others keep their keys.
    await sql(`UPDATE media.files SET original_name='z' WHERE id='${id(20)}'`);
    await sql(`UPDATE media.files SET original_name='a' WHERE id='${id(22)}'`);
    await sql(`UPDATE media.files SET original_name='y' WHERE id='${id(6)}'`);
    const next = await read({ first: 10, after, orderBy, where });
    expect(ids(next)).toEqual([23, 20].map(id));
  }),
  60000,
);
