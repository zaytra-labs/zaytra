import { PGlite } from "@electric-sql/pglite";
import { expect, test } from "@jest/globals";
import { drizzle } from "drizzle-orm/pglite";
import { TransactionManager } from "@zaytra/service-runtime";
import {
  ApplicationOrderField,
  ApplicationUserOrderField,
  ApplicationOAuthClientOrderField,
} from "../api/graphql-admin/generated/types.js";
import type { Database } from "../infrastructure/db/database.js";
import { ApplicationRepository } from "../repositories/ApplicationRepository.js";
import { ApplicationUserRepository } from "../repositories/application-user/ApplicationUserRepository.js";
import { ApplicationOAuthClientRepository } from "../repositories/ApplicationOAuthClientRepository.js";
import { mapApplicationConnectionInput as application } from "../resolvers/admin/ApplicationConnectionResolver.js";
import { mapApplicationOAuthClientConnectionInput as oauth } from "../resolvers/admin/ApplicationOAuthClientConnectionResolver.js";
import { mapApplicationUserConnectionInput as user } from "../resolvers/admin/ApplicationUserConnectionResolver.js";

const key = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const org = key(1);
const app = key(11);

test("SC-etd8 SC-0zlw application, identity and OAuth connection projections use their respective parents", async () => {
  const client = new PGlite();
  try {
    const db = drizzle(client) as unknown as Database;
    const tx = new TransactionManager(db);
    const apps = new ApplicationRepository(db, tx);
    const clients = new ApplicationOAuthClientRepository(db, tx);
    const users = (id: string) => new ApplicationUserRepository(db, tx, id, {} as never);
    await client.exec(`CREATE SCHEMA iam;
    CREATE TABLE iam.instance_settings (maintenance boolean);
    CREATE TABLE iam.organization (id uuid PRIMARY KEY,provisioning boolean,deleted_at timestamptz,
      lifecycle_state text DEFAULT 'ACTIVE',suspended boolean DEFAULT false);
    INSERT INTO iam.organization VALUES ('${org}',false,NULL),('${key(2)}',false,NULL),('${key(3)}',true,NULL);
    CREATE TABLE iam.application(id uuid PRIMARY KEY,organization_id uuid,name text,display_name text,description text,created_at timestamptz,updated_at timestamptz,deleted_at timestamptz);
    INSERT INTO iam.application VALUES
      ('${app}','${org}','alpha','Alpha',NULL,'2026-01-01','2026-01-01',NULL),
      ('${key(12)}','${org}','bravo','Bravo',NULL,'2026-01-02','2026-01-02','2026-01-03'),
      ('${key(13)}','${key(2)}','bravo','Bravo',NULL,'2026-01-02','2026-01-02',NULL),
      ('${key(14)}','${key(3)}','bravo','Bravo',NULL,'2026-01-02','2026-01-02',NULL);
    CREATE TABLE iam.application_policy (application_id uuid PRIMARY KEY, realm_id uuid,revision int,resource text);
    INSERT INTO iam.application_policy VALUES
      ('${app}','${key(21)}',1,'a'),('${key(12)}','${key(22)}',1,'b'),('${key(13)}','${key(23)}',1,'c');
    CREATE TABLE iam.application_identity (id text PRIMARY KEY,application_id uuid,name text,email text,
      first_name text,last_name text,status text,email_verified boolean,created_at timestamptz,updated_at timestamptz);
    INSERT INTO iam.application_identity VALUES
      ('a','${app}','alpha','a@example.test','Alpha','One','active',false,'2026-01-01','2026-01-01'),
      ('b','${app}','bravo','b@example.test','Bravo','Two','blocked',true,'2026-01-02','2026-01-02'),
      ('c','${key(12)}','bravo','c@example.test','Bravo','Two','blocked',true,'2026-01-02','2026-01-02');
    CREATE TABLE iam.oauth_client (id text PRIMARY KEY,realm_id uuid,client_id text,name text,public boolean DEFAULT false,
      environment text,redirect_uris text[] DEFAULT '{}',resource_audience text DEFAULT 'api',grant_types text[] DEFAULT '{}',
      response_types text[] DEFAULT '{}',token_endpoint_auth_method text DEFAULT 'client_secret_basic',require_pkce boolean DEFAULT true,
      protocol_policy_version int DEFAULT 1,skip_consent boolean DEFAULT true,enable_end_session boolean DEFAULT false, disabled boolean,revision int DEFAULT 1,
      created_at timestamptz,updated_at timestamptz,deleted_at timestamptz,created_by text DEFAULT 'owner',updated_by text DEFAULT 'owner');
    INSERT INTO iam.oauth_client(id,realm_id,client_id,name,environment,disabled,created_at,updated_at,deleted_at) VALUES
      ('a','${key(21)}','one','alpha','development',false,'2026-01-01','2026-01-01',NULL),
      ('b','${key(21)}','two','bravo','production',true,'2026-01-02','2026-01-02',NULL),
      ('c','${key(22)}','other','bravo','production',true,'2026-01-02','2026-01-02',NULL),
      ('d','${key(21)}','old','retired','production',true,'2026-01-02','2026-01-02','2026-01-03');`);

    const keys = await apps.getByKeys([
      { organizationId: org, id: app },
      { organizationId: org, id: key(13) },
    ]);
    expect(keys.map((row) => row.id)).toEqual([app]);
    const pages = await apps.getConnections(
      [org, key(2), key(3)].map((id) => application(id, { first: 3 })),
    );
    expect(pages).toMatchObject([{ totalCount: 2 }, { totalCount: 1 }, { totalCount: 0 }]);
    for (const where of [{ search: " BrAvO " }, { status: ["ARCHIVED"] }]) {
      const page = await apps.getConnection(application(org, { first: 2, where }));
      expect(page).toMatchObject({ totalCount: 1, edges: [{ nodeId: key(12) }] });
    }
    expect(() => application(org, { first: 2, where: { search: "🌱".repeat(257) } })).toThrow();
    for (const where of [{ search: " TWO " }, { status: ["BLOCKED"] }, { emailVerified: true }]) {
      const page = await users(app).getConnection(user(org, app, { first: 2, where }));
      expect(page).toMatchObject({ totalCount: 1, edges: [{ nodeId: "b" }] });
    }
    for (const where of [
      { search: " TWO " },
      { environment: ["PRODUCTION"] },
      { disabled: true },
      { archived: true },
    ]) {
      const page = await clients.getManagedConnection(oauth(org, app, { first: 2, where }));
      expect(page.totalCount).toBe(1);
      expect(page.edges[0]!.client.id).toBe("archived" in where ? "d" : "b");
    }
    const visible = await clients.getManagedConnection(
      oauth(org, app, { first: 2, where: { clientType: ["CONFIDENTIAL"] } }),
    );
    expect(visible.totalCount).toBe(2);
    expect(visible.edges.every((edge) => edge.client.clientType === "confidential")).toBe(true);
    for (const kind of ["applications", "users", "oauth"] as const) {
      const fields = Object.values(
        {
          applications: ApplicationOrderField,
          users: ApplicationUserOrderField,
          oauth: ApplicationOAuthClientOrderField,
        }[kind],
      );
      const a = kind === "applications" ? app : "a";
      const b = kind === "applications" ? key(12) : "b";
      const read = async (
        args: Omit<NonNullable<Parameters<typeof application>[1]>, "where"> & {
          where?: { search: string };
        },
        other = false,
      ) => {
        const parent = other ? key(12) : app;
        if (kind === "applications") {
          return apps.getConnection(application(other ? key(2) : org, args));
        }
        if (kind === "users") {
          return users(parent).getConnection(user(org, parent, args));
        }
        const page = await clients.getManagedConnection(oauth(org, parent, args));
        return {
          ...page,
          edges: page.edges.map(({ cursor, client }) => ({ cursor, nodeId: client.id })),
        };
      };
      for (const field of fields) {
        const orderBy = [{ field, direction: "asc" as const }];
        const first = await read({ first: 1, orderBy });
        const after = first.pageInfo.endCursor;
        expect(first).toMatchObject({ totalCount: 2, edges: [{ nodeId: a }] });
        const next = await read({ first: 1, after, orderBy });
        expect(next.edges[0]?.nodeId).toBe(b);
        expect((await read({ last: 1, before: next.pageInfo.startCursor, orderBy })).edges).toEqual(
          first.edges,
        );
        expect(
          (await read({ first: 1, orderBy: [{ field, direction: "desc" }] })).edges[0]?.nodeId,
        ).toBe(b);
        await expect(read({ first: 1, after, orderBy }, true)).rejects.toThrow();
        await expect(read({ first: 1, orderBy: [...orderBy, ...orderBy] })).rejects.toThrow();
      }
      const first = await read({ first: 1, orderBy: [] });
      const after = first.pageInfo.endCursor;
      const second = await read({ first: 1, after, orderBy: null });
      expect(await read({ first: 1, after: second.pageInfo.endCursor })).toMatchObject({
        totalCount: 2,
        edges: [],
        pageInfo: { startCursor: null, endCursor: null },
      });
      await expect(read({ first: 1, after, where: { search: "alpha" } })).rejects.toThrow();
      await expect(read({})).rejects.toThrow();
      await expect(read({ last: 1, after })).rejects.toThrow();
      await expect(read({ first: 101 })).rejects.toThrow();
    }
  } finally {
    await client.close();
  }
}, 60000);
