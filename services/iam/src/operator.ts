import { businessPoolOptions } from "@zaytra/service-runtime";
import { createHash, randomBytes } from "node:crypto";
import { Pool } from "pg";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { readPlatformUserId } from "./auth/platformUserId.js";
import { ApplicationAuthLiveStateInvalidationBus } from "./events/application-auth/index.js";
import { iamTransactions } from "./infrastructure/db/database.js";
import { ApplicationAuthConfigurationRepository } from "./repositories/ApplicationAuthConfigurationRepository.js";
import * as schema from "./repositories/models/index.js";
import {
  ApplicationAuthKeyring,
  EnvironmentApplicationAuthRootKeyProvider,
} from "./services/ApplicationAuthKeyring.js";

/** Only a deployment with database access can authorize this exact CLI request. */
export async function bootstrapOwner(
  databaseUrl: string,
  origin: string,
  userId: string,
  operatorId: string,
) {
  const target = readPlatformUserId(userId);
  const nonce = randomBytes(32).toString("base64url");
  const digest = createHash("sha256")
    .update(JSON.stringify([target, operatorId, nonce]))
    .digest("hex");
  const pool = new Pool({
    ...businessPoolOptions,
    connectionString: databaseUrl,
    max: 1,
    connectionTimeoutMillis: 10000,
  });
  try {
    const permit = await pool.query(
      "UPDATE iam.operator_state SET bootstrap_digest=$1,bootstrap_expires=now()+interval '2 minutes' WHERE singleton AND bootstrapped_at IS NULL",
      [digest],
    );
    if (!permit.rowCount) {
      return false;
    }
    const response = await fetch(new URL("/internal/operator-bootstrap", origin), {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(60000),
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId: target, operatorId, nonce }),
    }).catch(() => {
      throw new Error("IAM HTTP unavailable");
    });
    if (response.status === 403) {
      return false;
    }
    if (response.status !== 204) {
      throw new Error("IAM unavailable");
    }
    return true;
  } finally {
    await pool.end();
  }
}

export interface RootKeyRotation {
  from: number;
  to: number;
  /** Rotating an application realm signs its users out. The operator must accept that explicitly. */
  endApplicationSessions: boolean;
}

export type RootKeyRotationResult =
  | { status: "applications-pending"; applications: number }
  | { status: "locked"; remaining: number }
  | { status: "rotated"; applications: number; records: number; versionsInUse: number[] };

function readKeyring(environment: NodeJS.ProcessEnv, versions: number[]) {
  try {
    const keyring = new ApplicationAuthKeyring(
      EnvironmentApplicationAuthRootKeyProvider.fromEnvironment(environment),
    );
    keyring.assertVersionsAvailable(versions);
    return keyring;
  } catch {
    // The original message can quote a part of a malformed key map.
    throw new Error("IAM root keys unavailable");
  }
}

/**
 * Moves every realm and stored secret from one root key version to another. Both versions must be
 * in the environment, and every IAM replica must already write with the target version. The command
 * can be repeated: finished realms and records are skipped.
 */
export async function rotateRootKeys(
  databaseUrl: string,
  { from, to, endApplicationSessions }: RootKeyRotation,
  environment: NodeJS.ProcessEnv = process.env,
): Promise<RootKeyRotationResult> {
  const keyring = readKeyring(environment, [from, to]);
  if (from === to || keyring.activeVersion !== to) {
    throw new Error("IAM_APPLICATION_AUTH_ACTIVE_KEY_VERSION must already name the target version");
  }
  const pool = new Pool({
    ...businessPoolOptions,
    connectionString: databaseUrl,
    max: 2,
    connectionTimeoutMillis: 10000,
  });
  try {
    const db = drizzle(pool, { schema });
    const configurations = new ApplicationAuthConfigurationRepository(
      db,
      iamTransactions(db),
      keyring,
      // No transport is needed: replicas read the realm revision and the session state from
      // PostgreSQL on every request, so they see the rotation without a notification.
      new ApplicationAuthLiveStateInvalidationBus(),
    );
    const { authConfiguration, authRealm } = schema;
    const pinned = await db
      .select({ kind: authRealm.kind, applicationId: authRealm.applicationId })
      .from(authConfiguration)
      .innerJoin(authRealm, eq(authRealm.id, authConfiguration.realmId))
      .where(eq(authConfiguration.secretKeyVersion, from));
    const applications = pinned.flatMap(({ applicationId }) => applicationId ?? []);
    if (applications.length && !endApplicationSessions) {
      return { status: "applications-pending", applications: applications.length };
    }
    if (pinned.some(({ kind }) => kind === "platform")) {
      await configurations.rotatePlatformSecret(to);
    }
    for (const applicationId of applications) {
      await configurations.rotateRealmSecret(applicationId, to);
    }
    let records = 0;
    for (;;) {
      const { remaining, ...changed } = await configurations.reencryptStoredSecrets(from, to);
      const batch = Object.values(changed).reduce((sum, count) => sum + count, 0);
      records += batch;
      if (!remaining) {
        break;
      }
      if (!batch) {
        return { status: "locked", remaining };
      }
    }
    return {
      status: "rotated",
      applications: applications.length,
      records,
      versionsInUse: await configurations.listUsedKeyVersions(),
    };
  } finally {
    await pool.end();
  }
}
