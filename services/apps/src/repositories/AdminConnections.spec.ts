import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, test } from "@jest/globals";
import { drizzle } from "drizzle-orm/pglite";
import { AppOrderField } from "../api/graphql-admin/generated/types.js";
import { runWithContext, type ServiceContext } from "../context/index.js";
import { AppRepository, type AppConnectionInput } from "./app/AppRepository.js";
import { AppManifestSnapshotRepository } from "./manifest/AppManifestSnapshotRepository.js";
import { AppLifecycleOperationRepository } from "./lifecycle/AppLifecycleOperationRepository.js";

const id = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const tenant = <T>(projectId: string, run: () => Promise<T>) =>
  runWithContext({ project: { id: projectId } } as ServiceContext, run);

test("SC-gq44 SC-gq45 the catalog and both installation histories keep their own filters and cursors", async () => {
  const client = new PGlite();
  try {
    const db = drizzle(client);
    const tx = { getConnection: () => db } as never;
    const catalog = new AppRepository(db as never, tx);
    const operations = new AppLifecycleOperationRepository(db as never, tx);
    const snapshots = new AppManifestSnapshotRepository(db as never, tx);
    await client.exec(`CREATE SCHEMA apps;
    CREATE TABLE apps.app_catalog(
      project_id uuid, app_code text, version text, display_name text, description text, capabilities text, manifest jsonb,
      created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT '2026-01-01', PRIMARY KEY(project_id,app_code)
    );
    CREATE TABLE apps.app_installations(id uuid PRIMARY KEY,project_id uuid,app_code text,status text,created_at timestamptz,updated_at timestamptz);
    INSERT INTO apps.app_installations VALUES
      ('${id(11)}','${id(1)}','app-a','ACTIVE','2026-01-01','2026-01-01'),
      ('${id(12)}','${id(1)}','app-a','UNINSTALLED','2026-01-01','2026-01-01'),
      ('${id(13)}','${id(2)}','app-b','ACTIVE','2026-01-02','2026-01-02');
    CREATE TABLE apps.app_lifecycle_operations (id uuid PRIMARY KEY,installation_id uuid,created_at timestamptz);
    INSERT INTO apps.app_lifecycle_operations VALUES
      ('${id(21)}','${id(11)}','2026-01-01'),('${id(22)}','${id(11)}','2026-01-01'),
      ('${id(23)}','${id(12)}','2026-01-01'),('${id(24)}','${id(13)}','2026-01-01');
    CREATE TABLE apps.app_installation_manifest_snapshots AS TABLE apps.app_lifecycle_operations;`);
    await client.exec(
      readFileSync(
        new URL(
          "../../migrations/domains/9000_read_models/9000_read_models__app.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    const apps = ["a", "b"].map((key) => ({
      manifest: {
        code: "app-" + key,
        version: key,
        displayName: key,
        description: key,
        capabilities: [{ key }],
      },
    })) as unknown as Parameters<AppRepository["getConnection"]>[1];
    const read = (input: AppConnectionInput, projectId = id(1)) =>
      tenant(projectId, () => catalog.getConnection(input, apps));
    await read({ first: 1 });
    await client.exec("UPDATE apps.app_catalog SET updated_at='2026-01-02' WHERE app_code='app-b'");
    const values: Record<AppOrderField, string | boolean> = {
      code: "app-b",
      displayName: "b",
      version: "b",
      capabilities: "b",
      status: "UNINSTALLED",
      installed: false,
      updatedAt: "2026-01-02T00:00:00Z",
    };
    for (const field of Object.values(AppOrderField)) {
      const filtered = await read({ first: 1, where: { [field]: { _eq: values[field] } } });
      expect(filtered).toMatchObject({ totalCount: 1, edges: [{ nodeId: "app-b" }] });
      const orderBy = [{ field, direction: "asc" as const }];
      const first = await read({ first: 1, orderBy });
      expect(first.edges[0]?.nodeId).toBe(field === "installed" ? "app-b" : "app-a");
      const next = await read({ first: 1, after: first.pageInfo.endCursor, orderBy });
      expect(next.totalCount).toBe(2);
      expect(next.edges[0]?.nodeId).toBe(field === "installed" ? "app-a" : "app-b");
      expect((await read({ last: 1, before: next.pageInfo.startCursor, orderBy })).edges).toEqual(
        first.edges,
      );
      expect(
        (await read({ first: 1, orderBy: [{ field, direction: "desc" }] })).edges[0]?.nodeId,
      ).toBe(next.edges[0]?.nodeId);
    }
    expect(await read({ first: 1, where: { code: { _eq: "missing" } } })).toMatchObject({
      totalCount: 0,
      edges: [],
    });
    const after = (await read({ first: 1, orderBy: [] })).pageInfo.endCursor;
    await expect(read({ first: 1, after }, id(2))).rejects.toThrow();
    await expect(read({ first: 1, after, where: { installed: { _eq: true } } })).rejects.toThrow();
    await expect(read({})).rejects.toThrow();
    for (const repository of [operations, snapshots]) {
      await tenant(id(1), async () => {
        const page = await repository.getConnection(id(11), { first: 1 });
        expect(page).toMatchObject({ totalCount: 2, edges: [{ nodeId: id(22) }] });
        const after = page.pageInfo.endCursor;
        const next = await repository.getConnection(id(11), { first: 1, after });
        expect(next.edges[0]?.nodeId).toBe(id(21));
        expect(
          (await repository.getConnection(id(11), { last: 1, before: next.pageInfo.startCursor }))
            .edges,
        ).toEqual(page.edges);
        expect(
          await repository.getConnection(id(11), { first: 1, after: next.pageInfo.endCursor }),
        ).toMatchObject({
          totalCount: 2,
          edges: [],
          pageInfo: { startCursor: null, endCursor: null },
        });
        expect(await repository.getConnection(id(13), { first: 1 })).toMatchObject({
          totalCount: 0,
          edges: [],
        });
        for (const parent of [id(12), id(13)]) {
          await expect(repository.getConnection(parent, { first: 1, after })).rejects.toThrow();
        }
        await expect(repository.getConnection(id(13), {})).rejects.toThrow();
        await expect(repository.getConnection(id(11), { first: 1, last: 1 })).rejects.toThrow();
      });
    }
  } finally {
    await client.close();
  }
}, 60000);
