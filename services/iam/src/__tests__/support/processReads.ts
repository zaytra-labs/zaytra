import { describe, expect, it, jest } from "@jest/globals";
import { fork } from "node:child_process";
import { once } from "node:events";
import { resolve } from "node:path";
import { sql, type SQL } from "drizzle-orm";
import { v7 } from "uuid";
import { CacheSession, iamTags, InvalidationScope } from "@zaytra/cache";
import { AuthProvider } from "../../kernel/Authorizable.js";
import { AuthorizeScript, BatchAuthorizeScript } from "../../scripts/organization/index.js";
import { session, platformRealmId } from "../../repositories/models/index.js";
import { seed, type Fixture } from "./rbacStorage.js";
import type { StorageSetup } from "./authorizationReads.js";

type Observation = {
  pid: number;
  live: boolean[];
  error?: string;
  reads?: number;
  tags?: string[];
};
function observer(f: Fixture, sid: string) {
  const child = fork(resolve("src/__tests__/support/liveReader.ts"), [], {
    execArgv: ["--import", "tsx"],
    env: {
      PATH: process.env.PATH,
      NODE_ENV: "test",
      IAM_RBAC_TEST_DATABASE_URL: process.env.IAM_RBAC_TEST_DATABASE_URL,
    },
  });
  const closed = once(child, "exit");
  return {
    async read(
      mode: "live" | "on" | "off" | "transaction" = "live",
      name = f.p,
    ): Promise<Observation> {
      const probe = { sub: f.target, sid, org: f.org, p: f.p, name, mode };
      const response = await new Promise<Observation>((resolve, reject) => {
        const failure = () => {
          clear();
          reject(new Error("IAM reader exited before replying"));
        };
        const receive = (value: Observation) => {
          clear();
          resolve(value);
        };
        const timer = setTimeout(() => {
          clear();
          reject(new Error("IAM reader timed out"));
        }, 15000);
        const clear = () => {
          clearTimeout(timer);
          child.off("message", receive);
          child.off("exit", failure);
        };
        child.once("message", receive);
        child.once("exit", failure);
        child.send(probe);
      });
      if (response.error) {
        throw new Error(response.error);
      }
      expect(response.pid).not.toBe(process.pid);
      return response;
    },
    async stop() {
      if (child.connected) {
        child.send("stop");
      }
      const timeout = setTimeout(() => child.kill(), 4000);
      try {
        await closed;
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}

export function processReadCases(setup: StorageSetup) {
  describe("SC-v601 current authorization across processes without a listener", () => {
    it("sees own grants and revocations, keeps uncommitted changes local and survives rollback", async () => {
      const { pool, store } = setup();
      const f = await seed(store.db);
      const sid = v7();
      const peer = observer(f, sid);
      await pool.query("DELETE FROM iam.user_role WHERE id=$1", [f.assignmentId]);
      const request = { domain: f.projectP, resource: "project.data", action: "read" } as const;
      const single = new AuthorizeScript(store.services);
      const batch = new BatchAuthorizeScript(store.services);
      const call = jest.fn();
      const service = store.services as unknown as { broker: { call: typeof call } };
      const previous = service.broker;
      service.broker = { call };
      const local = async (allowed: boolean) =>
        store.asActor(
          f.target,
          f.org,
          async () => {
            const input = { subject: f.target, organizationId: f.org, ...request };
            expect((await single.run(input)).allowed).toBe(allowed);
            expect(
              (
                await batch.run({
                  organizationId: f.org,
                  requests: [
                    { userId: f.target, ...request },
                    { userId: f.target, ...request, action: "write" },
                    { userId: f.target, ...request },
                  ],
                })
              ).results,
            ).toEqual([allowed, false, allowed]);
            expect(await new AuthProvider().authorize(input)).toBe(allowed);
          },
          f.p,
        );
      try {
        await CacheSession.run(async () => {
          for (const grant of [true, false]) {
            for (const rollback of [true, false]) {
              await local(!grant);
              expect((await peer.read()).live).toEqual([!grant, false]);
              const abort = new Error("Intentional test rollback");
              const attempt = store.tx.run(async () => {
                const tx = store.tx.getConnection();
                if (grant) {
                  await tx.execute(sql`INSERT INTO iam.user_role(id,organization_id,user_id,domain,role_id)
                    VALUES (uuidv7(), ${f.org}, ${f.target}, ${f.projectP}, ${f.op})`);
                } else {
                  await tx.execute(
                    sql`DELETE FROM iam.user_role WHERE role_id=${f.op} AND user_id=${f.target}`,
                  );
                }
                InvalidationScope.touch(iamTags.org(f.org));
                await local(grant);
                expect((await peer.read()).live).toEqual([!grant, false]);
                if (rollback) {
                  throw abort;
                }
              });
              if (rollback) {
                await expect(attempt).rejects.toBe(abort);
              } else {
                await attempt;
              }
              const expected = rollback ? !grant : grant;
              await local(expected);
              expect((await peer.read()).live).toEqual([expected, false]);
              if (rollback) {
                const fresh = observer(f, sid);
                try {
                  expect((await fresh.read()).live).toEqual([expected, false]);
                } finally {
                  await fresh.stop();
                }
              }
            }
          }
        });
        expect(call).not.toHaveBeenCalled();
      } finally {
        service.broker = previous;
        await peer.stop();
      }
    }, 60000);

    it("resolves every context and separates live facts, issued claims and current project data", async () => {
      const { store } = setup();
      const f = await seed(store.db);
      const sid = v7();
      await store.db.insert(session).values({
        id: sid,
        realmId: platformRealmId,
        userId: f.target,
        token: v7(),
        expiresAt: new Date(Date.now() + 300000),
      });
      const peer = observer(f, sid);
      const org = iamTags.org(f.org),
        user = iamTags.user(f.target),
        project = iamTags.project(f.p);
      const realm = await store.db.execute<{ id: string }>(sql`SELECT ${platformRealmId} AS id`);
      const tags = [
        iamTags.realm(realm.rows[0]!.id),
        iamTags.client("zaytra-admin"),
        iamTags.instance("settings"),
        iamTags.grant(sid),
        iamTags.session(sid),
        user,
        org,
        project,
        iamTags.projectName(f.p),
      ].sort();
      const change = (tag: string, ...queries: SQL[]) =>
        store.tx.run(async () => {
          for (const query of queries) {
            await store.tx.getConnection().execute(query);
          }
          InvalidationScope.touch(tag);
        });
      const read = [true, false],
        write = [true, true],
        deny = [false, false];
      try {
        expect(await peer.read("on")).toMatchObject({
          live: read,
          signed: read,
          reads: 1,
          tags,
          complete: false,
        });
        expect(await peer.read("on")).toMatchObject({ reads: 2 });
        let reads = 2;
        for (const tag of tags) {
          await change(tag);
          expect(await peer.read("on")).toMatchObject({ reads: ++reads, complete: false, tags });
          expect(await peer.read("on")).toMatchObject({ reads: ++reads });
        }
        await change(org, sql`UPDATE iam.role_permission SET action='write' WHERE role_id=${f.op}`);
        expect(await peer.read("on")).toMatchObject({
          live: write,
          signed: write,
          fixed: read,
          reads: ++reads,
        });
        await change(org, sql`DELETE FROM iam.user_role WHERE role_id=${f.op}`);
        expect(await peer.read("on")).toMatchObject({ live: deny, signed: deny, fixed: read });
        await change(
          org,
          sql`UPDATE iam.organization_member SET is_owner=false WHERE organization_id=${f.org}`,
          sql`INSERT INTO iam.user_role(id,organization_id,domain,role_id,user_id)
            VALUES(uuidv7(),${f.org},'org',${f.admin},${f.target})`,
          sql`UPDATE iam.organization_member SET is_owner=true WHERE id=${f.membership}`,
        );
        expect(await peer.read("on")).toMatchObject({
          live: write,
          signed: write,
          owner: true,
        });
        await change(project, sql`UPDATE iam.project SET provisioning=true WHERE id=${f.p}`);
        expect(await peer.read("on")).toMatchObject({
          live: deny,
          signed: null,
          projectName: null,
          fixed: read,
        });
        await change(project, sql`UPDATE iam.project SET provisioning=false WHERE id=${f.p}`);
        expect(await peer.read("on")).toMatchObject({
          live: write,
          signed: write,
          projectName: f.p,
        });
        const renamed = v7();
        await change(
          iamTags.projectName(f.p),
          sql`UPDATE iam.project SET name=${renamed} WHERE id=${f.p}`,
        );
        expect(await peer.read("on")).toMatchObject({
          live: write,
          signed: null,
          projectName: renamed,
          fixed: read,
        });
        expect(await peer.read("on", renamed)).toMatchObject({
          live: write,
          signed: write,
          projectName: renamed,
        });
        for (const mode of ["transaction", "off"] as const) {
          const first = await peer.read(mode, renamed);
          expect(first).toMatchObject({ complete: false, signed: write });
          expect(await peer.read(mode, renamed)).toMatchObject({
            complete: false,
            reads: first.reads! + 1,
          });
        }
        expect(await peer.read("on", renamed)).toMatchObject({ complete: false, signed: write });
        await change(
          org,
          sql`UPDATE iam.organization_member SET is_owner=false WHERE id=${f.membership}`,
          sql`UPDATE iam.organization_member SET is_owner=true WHERE organization_id=${f.org} AND user_id=${f.owner}`,
          sql`DELETE FROM iam.organization_member WHERE id=${f.membership}`,
        );
        expect(await peer.read("on", renamed)).toMatchObject({
          live: deny,
          signed: null,
          fixed: read,
        });
        await change(iamTags.session(sid), sql`DELETE FROM iam.auth_session WHERE id=${sid}`);
        expect(await peer.read("on", renamed)).toMatchObject({ live: deny, signed: null });
      } finally {
        await peer.stop();
      }
    }, 60000);
  });
}
