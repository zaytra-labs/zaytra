import { beforeAll, beforeEach, afterAll, describe, expect, it } from "@jest/globals";
import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import {
  CACHE_SCHEMA_SQL,
  Cache,
  MemoryCacheStore,
  setCacheInstance,
  iamTags,
} from "@zaytra/cache";
import type { Database } from "../infrastructure/db/database.js";
import { PlatformCredentialRepository } from "../repositories/user/PlatformCredentialRepository.js";

const url = process.env.IAM_CREDENTIAL_TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;
integration("platform credentials PostgreSQL", () => {
  let pool: Pool;
  let repository: PlatformCredentialRepository;
  let originalHash: string;
  const cache = new MemoryCacheStore();
  const first = "credential-test-user-1";
  const second = "credential-test-user-2";
  beforeAll(async () => {
    pool = new Pool({ connectionString: url });
    if (!(await pool.query("SELECT to_regclass('iam.user') AS name")).rows[0].name) {
      await pool.query(
        readFileSync("migrations/domains/0000_foundation/0000_foundation__schema.sql", "utf8"),
      );
      await pool.query(
        readFileSync("migrations/domains/0100_identity/0100_identity__tables.sql", "utf8"),
      );
    }
    await pool.query(CACHE_SCHEMA_SQL);
    repository = new PlatformCredentialRepository(drizzle(pool) as Database);
    setCacheInstance(new Cache(cache));
    originalHash = await hashPassword("original-password");
  });
  beforeEach(async () => {
    await pool.query('DELETE FROM iam."user" WHERE id = ANY($1)', [[first, second]]);
    for (const [id, email] of [
      [first, "credential-first@example.test"],
      [second, "credential-second@example.test"],
    ]) {
      await pool.query(
        'INSERT INTO iam."user" (id,name,email,email_verified) VALUES ($1,$1,$2,true)',
        [id, email],
      );
      await pool.query(
        "INSERT INTO iam.account (id,user_id,account_id,provider_id,password) VALUES ($1,$1,$1,'credential',$2)",
        [id, originalHash],
      );
      for (const suffix of ["current", "other"]) {
        await pool.query(
          "INSERT INTO iam.session (id,user_id,token,expires_at) VALUES ($1,$2,$1,now()+interval '1 day')",
          [`${id}-${suffix}`, id],
        );
      }
    }
  });
  afterAll(async () => {
    if (pool) {
      await pool.query('DELETE FROM iam."user" WHERE id = ANY($1)', [[first, second]]);
      await pool.end();
    }
  });
  it("SC-c9a1: a wrong password does not change credentials and sessions", async () => {
    const result = await repository.change(first, `${first}-current`, {
      kind: "password",
      currentPassword: "wrong",
      newPassword: "replacement-password",
    });
    expect(result.userErrors[0].code).toBe("INVALID_CREDENTIALS");
    expect(
      (await pool.query("SELECT password FROM iam.account WHERE user_id=$1", [first])).rows[0]
        .password,
    ).toBe(originalHash);
    expect(
      (await pool.query("SELECT id FROM iam.session WHERE user_id=$1", [first])).rows,
    ).toHaveLength(2);
  });
  it("SC-c9a2: a password change keeps the current session and revokes the others", async () => {
    const result = await repository.change(first, `${first}-current`, {
      kind: "password",
      currentPassword: "original-password",
      newPassword: "replacement-password",
    });
    expect(result.success).toBe(true);
    const hash = (await pool.query("SELECT password FROM iam.account WHERE user_id=$1", [first]))
      .rows[0].password;
    expect(await verifyPassword({ hash, password: "replacement-password" })).toBe(true);
    expect(await verifyPassword({ hash, password: "original-password" })).toBe(false);
    expect((await pool.query("SELECT id FROM iam.session WHERE user_id=$1", [first])).rows).toEqual(
      [{ id: `${first}-current` }],
    );
    // The user tag version was bumped in the change transaction.
    const version = await pool.query("SELECT version FROM cache.tag_versions WHERE tag = $1", [
      iamTags.user(first),
    ]);
    expect(version.rows).toHaveLength(1);
  });
  it("SC-c9a3: a new email is normalized and loses the previous verification", async () => {
    expect(
      (
        await repository.change(first, `${first}-current`, {
          kind: "email",
          currentPassword: "original-password",
          newEmail: " Changed@Example.test ",
        })
      ).success,
    ).toBe(true);
    expect(
      (await pool.query('SELECT email,email_verified FROM iam."user" WHERE id=$1', [first]))
        .rows[0],
    ).toEqual({ email: "changed@example.test", email_verified: false });
  });
  it("SC-c9a4: concurrent changes to the same email have a single winner", async () => {
    const results = await Promise.all(
      [first, second].map((id) =>
        repository.change(id, `${id}-current`, {
          kind: "email",
          currentPassword: "original-password",
          newEmail: "shared@example.test",
        }),
      ),
    );
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(results.find((result) => !result.success)?.userErrors[0].code).toBe(
      "EMAIL_ALREADY_EXISTS",
    );
  });
  it("SC-c9a5: another user's or an expired session does not allow the change", async () => {
    const change = {
      kind: "email" as const,
      currentPassword: "original-password",
      newEmail: "changed@example.test",
    };
    expect((await repository.change(first, `${second}-current`, change)).userErrors[0].code).toBe(
      "UNAUTHORIZED",
    );
    await pool.query("UPDATE iam.session SET expires_at=now()-interval '1 second' WHERE id=$1", [
      `${first}-current`,
    ]);
    expect((await repository.change(first, `${first}-current`, change)).userErrors[0].code).toBe(
      "UNAUTHORIZED",
    );
  });
});
