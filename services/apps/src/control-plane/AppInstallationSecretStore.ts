import { fromEpochMilliseconds, pgInstant, instantParam } from "@zaytra/drizzle-query";
import { appWorkflowAuthority } from "../runtime/AppContextRunner.js";
import { InjectBroker, KernelError, type ServiceBroker } from "@zaytra/service-runtime";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { APP_SECRET_NAME_PATTERN, type AppExecutionContext } from "@zaytra/app-sdk";
import { Inject, Injectable } from "@nestjs/common";
import { getServiceConfig } from "@zaytra/service-config";
import { Repository } from "../repositories/Repository.js";
import { AppsCipher } from "./AppsCipher.js";

// A staged secret must outlive a key-rotation workflow that DBOS recovers late.
const configurationSchema = z
  .object({ staged_ttl_ms: z.number().int().min(60_000).max(604_800_000).default(86_400_000) })
  .strict()
  .prefault({});

const MAX_SECRET_VALUE_LENGTH = 16_384;

/** A platform-managed secret accepted by the Admin ingress, ready for the durable update. */
export interface IngestedSecret {
  readonly name: string;
  readonly secretHandle: string;
  /** Keyed fingerprint for idempotency content; never the value and never verifiable offline. */
  readonly fingerprint: string;
}

export interface SecretIngressScope {
  readonly organizationId: string;
  readonly projectId: string;
  readonly appCode: string;
  /** Null while the installation is being created; the durable create binds it on consumption. */
  readonly installationId: string | null;
  readonly actorId: string;
  readonly adminWritable: ReadonlySet<string>;
}

@Injectable()
export class AppInstallationSecretStore {
  private readonly cipher = AppsCipher.fromEnvironment();
  private readonly stagedTtlMs: number;

  constructor(
    @Inject(Repository)
    private readonly repository: Repository,
    @InjectBroker("apps") private readonly broker: ServiceBroker,
  ) {
    const { service } = getServiceConfig("apps");
    this.stagedTtlMs = configurationSchema.parse(service.secrets).staged_ttl_ms;
  }

  /**
   * Accepts write-only platform-managed secrets from an authorized Admin request. The values are
   * stored as ciphertext bound to the project, App, handle, actor and name; only the handles travel
   * into durable workflow input. App-managed names are rejected here and again when applied.
   */
  async ingest(
    scope: SecretIngressScope,
    secrets: readonly { readonly name: string; readonly value: string }[],
  ): Promise<readonly IngestedSecret[]> {
    for (const secret of secrets) {
      assertPlatformSecret(scope.adminWritable, secret.name);
      if (!secret.value || secret.value.length > MAX_SECRET_VALUE_LENGTH) {
        throw new KernelError("SECRET_INPUT_INVALID", "SECRET_INPUT_INVALID");
      }
    }
    return this.repository.txManager.run(async () => {
      await this.repository.db.execute(sql`DELETE FROM apps.app_secret_ingress
        WHERE project_id=${scope.projectId}::uuid AND consumed_at IS NULL AND expires_at <= now()`);
      const expiresAt = fromEpochMilliseconds(Date.now() + this.stagedTtlMs);
      const ingested: IngestedSecret[] = [];
      for (const secret of secrets) {
        const secretHandle = randomUUID();
        const ciphertext = this.cipher.seal(
          "secret-ingress",
          secret.value,
          ingressBinding(scope, secretHandle, secret.name),
        );
        await this.repository.db.execute(sql`INSERT INTO apps.app_secret_ingress
          (id,organization_id,project_id,app_code,installation_id,actor_id,name,ciphertext,expires_at)
          VALUES (${secretHandle}::uuid,${scope.organizationId}::uuid,${scope.projectId}::uuid,
            ${scope.appCode},${scope.installationId}::uuid,${scope.actorId},${secret.name},
            ${ciphertext},${instantParam(expiresAt)})`);
        ingested.push({
          name: secret.name,
          secretHandle,
          fingerprint: this.cipher.fingerprint(secret.value, [
            scope.projectId,
            scope.appCode,
            secret.name,
          ]),
        });
      }
      return ingested;
    });
  }

  /**
   * Applies an ingested platform secret to an installation inside the caller's transaction.
   * A repeat with the same request key is a no-op; another request cannot reuse the handle.
   */
  async applyIngress(
    scope: SecretIngressScope & { readonly installationId: string },
    input: Readonly<{ name: string; secretHandle: string; requestKey: string }>,
  ): Promise<void> {
    assertPlatformSecret(scope.adminWritable, input.name);
    if (!input.requestKey || input.requestKey.length > 256) {
      throw new KernelError("SECRET_REQUEST_KEY_REQUIRED", "SECRET_REQUEST_KEY_REQUIRED");
    }
    await this.repository.txManager.run(async () => {
      const rows = await this.repository.db.execute<{
        ciphertext: string;
        expires_at: string;
        request_key: string | null;
      }>(sql`SELECT ciphertext, expires_at, request_key FROM apps.app_secret_ingress
        WHERE id=${input.secretHandle}::uuid AND organization_id=${scope.organizationId}::uuid
          AND project_id=${scope.projectId}::uuid AND app_code=${scope.appCode}
          AND actor_id=${scope.actorId} AND name=${input.name}
          AND (installation_id IS NULL OR installation_id=${scope.installationId}::uuid)
        FOR UPDATE`);
      const ingress = rows.rows[0];
      if (!ingress) {
        throw new KernelError("NOT_FOUND", "NOT_FOUND");
      }
      if (ingress.request_key) {
        if (ingress.request_key !== input.requestKey) {
          throw new KernelError("SECRET_HANDLE_CONSUMED", "SECRET_HANDLE_CONSUMED");
        }
        return;
      }
      if (pgInstant(ingress.expires_at) <= fromEpochMilliseconds(Date.now())) {
        throw new KernelError("SECRET_HANDLE_EXPIRED", "SECRET_HANDLE_EXPIRED");
      }
      const value = this.cipher.open(
        "secret-ingress",
        ingress.ciphertext,
        ingressBinding(scope, input.secretHandle, input.name),
      );
      await this.repository.secret.setPlatform(
        scope.installationId,
        input.name,
        this.cipher.seal("installation-secret", value, [scope.installationId, input.name]),
      );
      await this.repository.db.execute(sql`UPDATE apps.app_secret_ingress
        SET ciphertext='', request_key=${input.requestKey}, consumed_at=now(),
            installation_id=${scope.installationId}::uuid
        WHERE id=${input.secretHandle}::uuid`);
    });
  }

  async resolve(installationId: string, appCode: string, name: string): Promise<string> {
    const row = await this.repository.secret.resolve(installationId, appCode, name);
    if (!row || row.appCode !== appCode) {
      throw new Error(`App installation secret "${name}" is not available`);
    }
    if (row.installationStatus === "UNINSTALLED") {
      throw new Error(`App installation secret "${name}" has been revoked`);
    }
    return this.cipher.open("installation-secret", row.ciphertext, [installationId, name]);
  }

  revision(installationId: string, appCode: string): Promise<string> {
    return this.repository.secret.revision(installationId, appCode);
  }

  /** Stages an App-managed key generation; platform-managed names are not the App's to stage. */
  async stage(
    context: AppExecutionContext,
    name: string,
    value: string,
    adminWritable: ReadonlySet<string>,
  ): Promise<{ secretHandle: string; expiresAt: string }> {
    if (
      context.actor?.type !== "USER" ||
      !context.actor.id ||
      !APP_SECRET_NAME_PATTERN.test(name) ||
      !value ||
      value.length > MAX_SECRET_VALUE_LENGTH
    ) {
      throw new KernelError("SECRET_INPUT_INVALID", "SECRET_INPUT_INVALID");
    }
    if (adminWritable.has(name)) {
      throw new KernelError("APP_SECRET_PLATFORM_MANAGED", "APP_SECRET_PLATFORM_MANAGED");
    }
    const secretHandle = randomUUID();
    const expiresAt = fromEpochMilliseconds(Date.now() + this.stagedTtlMs);
    const ciphertext = this.cipher.seal(
      "staged-secret",
      value,
      stagedBinding(context.installationId, secretHandle, context.actor.id, name),
    );
    return this.repository.txManager.run(async () => {
      // Expired handles that were never activated are orphans; activated generations are kept.
      await this.repository.db.execute(sql`DELETE FROM apps.app_staged_secrets
        WHERE installation_id=${context.installationId}::uuid AND consumed_at IS NULL
          AND expires_at <= now()`);
      const result = await this.repository.db.execute(sql`INSERT INTO apps.app_staged_secrets
        (id,installation_id,organization_id,project_id,actor_id,name,ciphertext,expires_at)
        SELECT ${secretHandle}::uuid,id,organization_id,project_id,${context.actor!.id},${name},${ciphertext},${instantParam(expiresAt)}
        FROM apps.app_installations WHERE id=${context.installationId}::uuid AND organization_id=${context.organizationId}::uuid
          AND project_id=${context.projectId}::uuid AND app_code=${context.appCode} AND status<>'UNINSTALLED'
        RETURNING id`);
      if (!result.rows.length) {
        throw new KernelError("NOT_FOUND", "NOT_FOUND");
      }
      return { secretHandle, expiresAt };
    });
  }

  async resolveStaged(context: AppExecutionContext, handle: string): Promise<string> {
    const staged = await this.staged(context, handle);
    if (staged.request_key || pgInstant(staged.expires_at) <= fromEpochMilliseconds(Date.now())) {
      throw new KernelError("SECRET_HANDLE_EXPIRED", "SECRET_HANDLE_EXPIRED");
    }
    return this.cipher.open(
      "staged-secret",
      staged.ciphertext,
      stagedBinding(context.installationId, handle, context.actor!.id!, staged.name),
    );
  }

  /**
   * Activates a staged generation under its immutable name. A repeat with the same request key
   * returns the name without the consumed ciphertext, so recovery after a partial rotation never
   * depends on resolving an already activated handle.
   */
  async activate(
    context: AppExecutionContext,
    handle: string,
    requestKey: string,
  ): Promise<{ name: string }> {
    if (!requestKey || requestKey.length > 256) {
      throw new KernelError("SECRET_REQUEST_KEY_REQUIRED", "SECRET_REQUEST_KEY_REQUIRED");
    }
    return this.repository.txManager.run(async () => {
      const staged = await this.staged(context, handle, true);
      if (staged.request_key) {
        if (staged.request_key !== requestKey) {
          throw new KernelError("SECRET_HANDLE_CONSUMED", "SECRET_HANDLE_CONSUMED");
        }
        return { name: staged.name };
      }
      if (pgInstant(staged.expires_at) <= fromEpochMilliseconds(Date.now())) {
        throw new KernelError("SECRET_HANDLE_EXPIRED", "SECRET_HANDLE_EXPIRED");
      }
      const value = this.cipher.open(
        "staged-secret",
        staged.ciphertext,
        stagedBinding(context.installationId, handle, context.actor!.id!, staged.name),
      );
      // Key generations use immutable names: a name is never overwritten and
      // never reused after revocation.
      if (
        !(await this.repository.secret.activate(
          context.installationId,
          staged.name,
          this.cipher.seal("installation-secret", value, [context.installationId, staged.name]),
        ))
      ) {
        throw new KernelError("APP_SECRET_NAME_ALREADY_USED", "APP_SECRET_NAME_ALREADY_USED");
      }
      await this.repository.db
        .execute(sql`UPDATE apps.app_staged_secrets SET request_key=${requestKey},ciphertext='',consumed_at=now()
        WHERE id=${handle}::uuid AND installation_id=${context.installationId}::uuid`);
      return { name: staged.name };
    });
  }

  async revoke(context: AppExecutionContext, name: string): Promise<void> {
    if (!APP_SECRET_NAME_PATTERN.test(name)) {
      throw new KernelError("SECRET_INPUT_INVALID", "SECRET_INPUT_INVALID");
    }
    const result = await this.broker.runWorkflow<{ revoked: boolean }>(
      "apps.secretRevoke",
      {
        organizationId: context.organizationId,
        projectId: context.projectId,
        installationId: context.installationId,
        appCode: context.appCode,
        userId: context.actor?.type === "USER" ? context.actor.id : undefined,
        name,
      },
      {
        source: "content",
        organizationId: context.organizationId,
        resourceId: context.installationId,
        operation: "secretRevoke",
        content: { name, requestId: randomUUID() },
      },
      appWorkflowAuthority(context),
    );
    if (!result.revoked) {
      throw new KernelError("APP_SECRET_OBLIGATIONS_OPEN", "APP_SECRET_OBLIGATIONS_OPEN");
    }
  }

  private async staged(context: AppExecutionContext, handle: string, lock = false) {
    if (context.actor?.type !== "USER" || !context.actor.id || !/^[0-9a-f-]{36}$/i.test(handle)) {
      throw new KernelError("NOT_FOUND", "NOT_FOUND");
    }
    const rows = await this.repository.db.execute<
      { name: string; ciphertext: string; expires_at: string; request_key: string | null } & Record<
        string,
        unknown
      >
    >(sql`
      SELECT s.name,s.ciphertext,s.expires_at,s.request_key FROM apps.app_staged_secrets s
      JOIN apps.app_installations i ON i.id=s.installation_id
      WHERE s.id=${handle}::uuid AND s.installation_id=${context.installationId}::uuid AND s.organization_id=${context.organizationId}::uuid
        AND s.project_id=${context.projectId}::uuid AND s.actor_id=${context.actor.id} AND i.app_code=${context.appCode} AND i.status<>'UNINSTALLED'
      ${lock ? sql`FOR UPDATE OF s` : sql``}`);
    if (!rows.rows[0]) {
      throw new KernelError("NOT_FOUND", "NOT_FOUND");
    }
    return rows.rows[0];
  }
}

function assertPlatformSecret(adminWritable: ReadonlySet<string>, name: string): void {
  if (!APP_SECRET_NAME_PATTERN.test(name)) {
    throw new KernelError("SECRET_INPUT_INVALID", "SECRET_INPUT_INVALID");
  }
  // App-managed names are immutable key generations; the generic write would overwrite them.
  if (!adminWritable.has(name)) {
    throw new KernelError("APP_SECRET_APP_MANAGED", "APP_SECRET_APP_MANAGED");
  }
}

function ingressBinding(
  scope: Pick<SecretIngressScope, "projectId" | "appCode" | "actorId">,
  handle: string,
  name: string,
): readonly string[] {
  return [scope.projectId, scope.appCode, handle, scope.actorId, name];
}

function stagedBinding(
  installationId: string,
  handle: string,
  actorId: string,
  name: string,
): readonly string[] {
  return [installationId, handle, actorId, name];
}
