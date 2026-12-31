import { fromEpochMilliseconds } from "@zaytra/drizzle-query/time";
import { createHash } from "node:crypto";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { TransactionManager } from "@zaytra/service-runtime";
import type { Database } from "../../infrastructure/db/database.js";
import { BaseRepository } from "../BaseRepository.js";
import { appInstallationSecrets, appInstallations } from "../models/index.js";

export interface ResolvedInstallationSecret {
  readonly ciphertext: string;
  readonly installationStatus: string;
  readonly appCode: string;
}

export class AppInstallationSecretRepository extends BaseRepository {
  constructor(db: Database, txManager: TransactionManager<Database>) {
    super(db, txManager);
  }

  /**
   * Sets or replaces a platform-managed secret. Only names the App declares Admin-writable reach
   * this method; App-managed key generations are written by `activate` alone.
   */
  async setPlatform(installationId: string, name: string, ciphertext: string): Promise<void> {
    await this.connection
      .insert(appInstallationSecrets)
      .values({ installationId, name, ciphertext, revokedAt: null })
      .onConflictDoUpdate({
        target: [appInstallationSecrets.installationId, appInstallationSecrets.name],
        set: {
          ciphertext,
          version: sql`${appInstallationSecrets.version} + 1`,
          revokedAt: null,
          updatedAt: fromEpochMilliseconds(Date.now()),
        },
      });
  }

  /**
   * Inserts a new key generation. A name is never reused: an active secret and a revoked
   * tombstone both reject it, so a new key always needs a new name. Returns false when taken.
   */
  async activate(installationId: string, name: string, ciphertext: string): Promise<boolean> {
    const rows = await this.connection
      .insert(appInstallationSecrets)
      .values({ installationId, name, ciphertext, revokedAt: null })
      .onConflictDoNothing({
        target: [appInstallationSecrets.installationId, appInstallationSecrets.name],
      })
      .returning({ id: appInstallationSecrets.id });
    return rows.length > 0;
  }

  /**
   * Idempotent: revoking an absent or already revoked name changes nothing. The row stays as a
   * tombstone without ciphertext, recording that the name existed.
   */
  async revoke(installationId: string, appCode: string, name: string): Promise<boolean> {
    const result = await this.connection.execute(sql`
      UPDATE apps.app_installation_secrets s SET revoked_at = now(), ciphertext = '', version = s.version + 1, updated_at = now()
      FROM apps.app_installations i
      WHERE i.id = s.installation_id AND i.app_code = ${appCode} AND s.installation_id = ${installationId}::uuid
        AND s.name = ${name} AND s.revoked_at IS NULL RETURNING s.installation_id
    `);
    return result.rows.length === 1;
  }

  async resolve(
    installationId: string,
    appCode: string,
    name: string,
  ): Promise<ResolvedInstallationSecret | null> {
    const rows = await this.connection
      .select({
        ciphertext: appInstallationSecrets.ciphertext,
        installationStatus: appInstallations.status,
        appCode: appInstallations.appCode,
      })
      .from(appInstallationSecrets)
      .innerJoin(appInstallations, eq(appInstallations.id, appInstallationSecrets.installationId))
      .where(
        and(
          eq(appInstallationSecrets.installationId, installationId),
          eq(appInstallationSecrets.name, name),
          eq(appInstallations.appCode, appCode),
          isNull(appInstallationSecrets.revokedAt),
        ),
      )
      .limit(1);

    return rows[0] ?? null;
  }

  async revision(installationId: string, appCode: string): Promise<string> {
    const [installation] = await this.connection
      .select({ id: appInstallations.id, status: appInstallations.status })
      .from(appInstallations)
      .where(and(eq(appInstallations.id, installationId), eq(appInstallations.appCode, appCode)))
      .limit(1);
    if (!installation || installation.status === "UNINSTALLED") {
      throw new Error("APP_EXECUTION_CONTEXT_REQUIRED");
    }
    const versions = await this.connection
      .select({ name: appInstallationSecrets.name, version: appInstallationSecrets.version })
      .from(appInstallationSecrets)
      .where(
        and(
          eq(appInstallationSecrets.installationId, installationId),
          isNull(appInstallationSecrets.revokedAt),
        ),
      )
      .orderBy(asc(appInstallationSecrets.name));
    return createHash("sha256").update(JSON.stringify(versions)).digest("hex");
  }

  async listActiveNames(installationId: string): Promise<readonly string[]> {
    const rows = await this.connection
      .select({ name: appInstallationSecrets.name })
      .from(appInstallationSecrets)
      .where(
        and(
          eq(appInstallationSecrets.installationId, installationId),
          isNull(appInstallationSecrets.revokedAt),
        ),
      )
      .orderBy(asc(appInstallationSecrets.name));
    return Object.freeze(rows.map((row) => row.name));
  }

  /**
   * Ends the credentials of every installation of a withdrawn App. Names stay as tombstones, so the
   * result remains reviewable. A repeat finds nothing to revoke.
   */
  async revokeApp(appCode: string): Promise<number> {
    await this.connection.execute(sql`
      DELETE FROM apps.app_staged_secrets s USING apps.app_installations i
      WHERE i.id = s.installation_id AND i.app_code = ${appCode}
    `);
    await this.connection.execute(
      sql`DELETE FROM apps.app_secret_ingress WHERE app_code = ${appCode}`,
    );
    const tokens = await this.connection.execute(sql`
      UPDATE apps.app_installation_receiver_tokens t SET status = 'REVOKED', retire_at = NULL
      FROM apps.app_installations i
      WHERE i.id = t.installation_id AND i.app_code = ${appCode}
        AND t.status IN ('ACTIVE', 'RETIRING') RETURNING t.id
    `);
    const secrets = await this.connection.execute(sql`
      UPDATE apps.app_installation_secrets s SET revoked_at = now(), ciphertext = '', version = s.version + 1, updated_at = now()
      FROM apps.app_installations i
      WHERE i.id = s.installation_id AND i.app_code = ${appCode} AND s.revoked_at IS NULL
      RETURNING s.id
    `);
    return tokens.rows.length + secrets.rows.length;
  }

  async deleteAll(installationId: string): Promise<void> {
    await this.connection.execute(sql`
      DELETE FROM apps.app_staged_secrets WHERE installation_id = ${installationId}::uuid
    `);
    await this.connection.execute(sql`
      DELETE FROM apps.app_secret_ingress WHERE installation_id = ${installationId}::uuid
    `);
    await this.connection
      .delete(appInstallationSecrets)
      .where(eq(appInstallationSecrets.installationId, installationId));
  }
}
