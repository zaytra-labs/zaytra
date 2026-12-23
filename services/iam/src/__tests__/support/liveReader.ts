/** A second IAM process with PostgreSQL versions and no notification listener. */
import "reflect-metadata";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { Pool } from "pg";
import Fastify from "fastify";
import { drizzle } from "drizzle-orm/node-postgres";
import {
  Cache,
  CacheSession,
  MemoryValueStore,
  PostgresVersionStore,
  setCacheInstance,
  type Dependencies,
} from "@zaytra/cache";
import { TransactionManager } from "@zaytra/service-runtime";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { authorizeAdminContext } from "@zaytra/rbac";
import {
  AdminContextVerifier,
  parseResolvedAdminAccessContextEnvelope,
} from "@zaytra/request-context";
import { AdminContextSigner } from "../../../../../infra/federation/plugins/admin-context/AdminContextSigner.js";
import { adminContextHttpPlugin } from "../../api/http/admin-context/adminContextHttpPlugin.js";
import type { Kernel } from "../../kernel/Kernel.js";
import { AuthSessionRepositoryFactory } from "../../repositories/auth-session/AuthSessionRepository.js";
import { AuthorizationStateReader } from "../../repositories/authorization/AuthorizationStateReader.js";
import { ProjectRepository } from "../../repositories/project/ProjectRepository.js";
import { UserRepository } from "../../repositories/user/UserRepository.js";
import * as schema from "../../repositories/models/index.js";
import { authorize } from "../../services/authorize.js";
import type { Database } from "../../infrastructure/db/database.js";

type Probe = {
  sub: string;
  sid: string;
  org: string;
  p: string;
  name: string;
  mode: "on" | "off" | "transaction" | "live";
};
const pool = new Pool({
  connectionString: process.env.IAM_RBAC_TEST_DATABASE_URL,
  max: 5,
  connectionTimeoutMillis: 5000,
});
const db: Database = drizzle(pool, { schema });
const tx = TransactionManager.forService("iam", db);
const project = new ProjectRepository(db, tx);
const authorization = new AuthorizationStateReader(db, tx);
const sessions = new AuthSessionRepositoryFactory(db, tx);
const user = new UserRepository(db, tx);
const applicationTokenValidation = {
  validateAdminAccessToken: async (_token: string): Promise<unknown> => null,
};
const app = Fastify();
const serviceToken = randomUUID();
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const signer = new AdminContextSigner(
  "fixture",
  privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
);
const verifier = new AdminContextVerifier({
  publicKeys: { fixture: publicKey.export({ type: "spki", format: "pem" }).toString() },
});
const versions = new PostgresVersionStore(pool, 5000);
const epoch = await versions.epoch();
let cache: Cache | undefined;
let reads = 0;
let original: string | undefined;
let coverage: Dependencies | undefined;
await app.register(adminContextHttpPlugin, {
  serviceToken,
  kernel: {
    applicationTokenValidation,
    repository: { authorization, user, project, txManager: tx },
  } as unknown as Kernel,
});

async function probe({ sub, sid, org, p, name, mode }: Probe) {
  const setting = mode === "off" ? "off" : "on";
  if (cache?.options.mode !== setting) {
    cache?.close();
    cache = setCacheInstance(
      new Cache({ values: new MemoryValueStore(), versions, epoch }, { mode: setting }),
    );
  }
  const check = {
    domain: `project:${p}` as const,
    resource: "project.data" as const,
    action: "read" as const,
  };
  const tuples = [
    { ...check, userId: sub },
    { ...check, userId: sub, action: "write" },
  ];
  const live = await authorize(authorization, { organizationId: org }, tuples);
  if (mode === "live") {
    return { live, pid: process.pid };
  }
  // Supply the fixture grant while checking the actual platform session on each request.
  applicationTokenValidation.validateAdminAccessToken = async () => {
    const active = await sessions.forRealm({ kind: "platform" }).validate(sub, sid);
    if (!active) {
      return { status: "invalid", reasonCategory: "session_inactive" };
    }
    return {
      status: "active",
      realm: { id: active.session.realmId },
      userId: sub,
      sessionId: sid,
      clientId: "zaytra-admin",
      tokenFamilyId: sid,
      scopes: ["openid"],
      expiresAt: active.session.expiresAt,
      expirySource: "session",
    };
  };
  const requestId = randomUUID();
  const resolve = async () => {
    reads++;
    const response = await app.inject({
      method: "POST",
      url: "/internal/admin-context/resolve",
      headers: { authorization: "Bearer " + serviceToken },
      payload: {
        accessToken: "fixture",
        organizationId: encodeGlobalIdByType(org, GlobalIdEntity.Organization),
        projectName: name,
        requestId,
      },
    });
    if (response.statusCode === 401 || response.statusCode === 403) {
      return null;
    }
    if (response.statusCode !== 200) {
      throw new Error(`IAM context response ${response.statusCode}`);
    }
    const value = response.json();
    coverage = value.cache;
    return parseResolvedAdminAccessContextEnvelope(value);
  };
  const load = async () => {
    const context = await resolve();
    return context ? signer.sign(context, requestId) : undefined;
  };
  const current = await (mode === "transaction" ? tx.run(load) : load());
  original ??= current;
  const signed = current ? verifier.verify(current) : null;
  const fixed = original ? verifier.verify(original) : null;
  const object = await CacheSession.run(() =>
    project.findIdentityById({ id: p, organizationId: org }),
  );
  return {
    pid: process.pid,
    live,
    reads,
    complete: coverage?.complete,
    tags: coverage?.d.map(([key]) => key).sort(),
    signed: signed
      ? [
          authorizeAdminContext(signed, check),
          authorizeAdminContext(signed, { ...check, action: "write" }),
        ]
      : null,
    fixed: fixed
      ? [
          authorizeAdminContext(fixed, check),
          authorizeAdminContext(fixed, { ...check, action: "write" }),
        ]
      : null,
    owner: signed?.isOrganizationOwner,
    projectName: object?.name ?? null,
  };
}

process.on("message", async (input: Probe | "stop") => {
  if (input === "stop") {
    cache?.close();
    await app.close();
    await pool.end();
    process.disconnect();
    return;
  }
  try {
    process.send!(await probe(input));
  } catch (error) {
    process.send!({ error: error instanceof Error ? error.message : "Reader failed" });
  }
});
