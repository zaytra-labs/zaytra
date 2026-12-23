import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, expect, test } from "@jest/globals";
import { PGlite } from "@electric-sql/pglite";
import { PgDialect } from "drizzle-orm/pg-core";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { fileRelayQuery } from "./FileRepository";
let db: PGlite;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`CREATE SCHEMA media;
 CREATE TABLE media.files(id uuid PRIMARY KEY,asset_group_id uuid,owner_type text,width integer,height integer,media_type text,processing_status text,deleted_at timestamptz);
 CREATE TABLE media.file_back_refs(file_id uuid,entity_id text);
 CREATE INDEX ON media.file_back_refs(file_id);
 INSERT INTO media.files VALUES ('${id(1)}','${id(10)}','project',100,200,'IMAGE','READY',NULL),('${id(2)}','${id(10)}','project',20,30,'IMAGE','READY',NULL),('${id(3)}','${id(11)}','project',100,200,'IMAGE','READY',NULL);
 ALTER TABLE media.files ADD COLUMN meta jsonb,ADD COLUMN access text DEFAULT 'PUBLIC';
 INSERT INTO media.file_back_refs VALUES ('${id(1)}','a'),('${id(1)}','b');
 `);
  await db.exec(
    readFileSync(
      new URL(
        "../../migrations/domains/9000_relation_filters/9001_relation_filters__file_usage.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      new URL(
        "../../migrations/domains/9000_relation_filters/9002_relation_filters__library_visibility.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
});
afterAll(async () => {
  await db?.close();
});
function query(where: object) {
  return new PgDialect().sqlToQuery(
    fileRelayQuery.getQueryBuilder().getSql({
      select: ["id"],
      where,
      scope: {
        access: { _eq: "PUBLIC" },
        assetGroupId: { _eq: id(10) },
        deletedAt: { _is: null },
      },
    }),
  );
}
async function rows(where: object) {
  const q = query(where);
  return (await db.query(q.sql, q.params)).rows;
}
test("zero usage, reference count and owner scope", async () => {
  expect(await rows({ usage: { count: { _eq: 0 } } })).toEqual([{ id: id(2) }]);
  expect(await rows({ usage: { count: { _eq: 2 } }, width: { _gte: 100 } })).toEqual([
    { id: id(1) },
  ]);
  expect(await rows({ assetGroupId: { _eq: id(11) } })).toHaveLength(0);
  await db.exec(`DELETE FROM media.file_back_refs WHERE file_id='${id(1)}';`);
  expect(await rows({ usage: { count: { _eq: 0 } } })).toHaveLength(2);
});
test("private files cannot be recovered through a filter or affect the count", async () => {
  await db.exec(`INSERT INTO media.files(id, asset_group_id, access) VALUES
    ('${id(4)}','${id(10)}','PRIVATE'),
    ('${id(5)}','${id(10)}','PRIVATE');`);
  expect(await rows({ _not: { width: { _eq: 999 } } })).toHaveLength(2);
  for (const invalid of [
    id(1),
    "malformed",
    encodeGlobalIdByType(id(1), GlobalIdEntity.Organization),
  ]) {
    expect(() => query({ id: { _eq: invalid } })).toThrow();
  }
  const fileId = (n: number) => encodeGlobalIdByType(id(n), GlobalIdEntity.File);
  expect(await rows({ id: { _in: [fileId(4), fileId(5)] } })).toHaveLength(0);
  expect(await rows({ id: { _eq: fileId(1) } })).toEqual([{ id: id(1) }]);
  const statement = new PgDialect().sqlToQuery(
    fileRelayQuery.getCountSql({
      scope: { access: { _eq: "PUBLIC" }, assetGroupId: { _eq: id(10) } },
    }),
  );
  const result = await db.query(statement.sql, statement.params);
  expect(Number(Object.values(result.rows[0] as Record<string, unknown>)[0])).toBe(2);
});
test("usage plan for 5000 files and 20000 references", async () => {
  await db.exec(`INSERT INTO media.files(id,asset_group_id,owner_type) SELECT md5('f'||n)::uuid,'${id(10)}','project' FROM generate_series(1,5000)n;
 INSERT INTO media.file_back_refs SELECT md5('f'||((n+3)/4))::uuid,n::text FROM generate_series(1,20000)n; ANALYZE;`);
  const q = query({ usage: { count: { _gt: 0 } } });
  const plan = await db.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${q.sql}`, q.params);
  writeFileSync("/tmp/admin-relation-media-explain.json", JSON.stringify(plan.rows, null, 2));
  expect(plan.rows).toHaveLength(1);
}, 30000);
