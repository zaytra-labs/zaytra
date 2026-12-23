/** Run with yarn tsx --conditions=zaytra-source services/iam/benchmarks/admin-context.ts. */
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { registerRbacContribution, snapshotRbacCatalog, type ResourceName } from "@zaytra/rbac";
import { AdminContextVerifier, type ResolvedAdminAccessContext } from "@zaytra/request-context";
import { AdminContextSigner } from "../../../infra/federation/plugins/admin-context/AdminContextSigner.js";
import { AuthorizationPolicy } from "../src/authorization/AuthorizationPolicy.js";
import { createEvaluator } from "../src/casbin/CasbinEvaluator.js";
import { accessSnapshot } from "../src/__tests__/support/accessSnapshot.js";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const signer = new AdminContextSigner(
  "bench",
  privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
);
const verifier = new AdminContextVerifier({
  publicKeys: { bench: publicKey.export({ type: "spki", format: "pem" }).toString() },
});
const organizationId = randomUUID();
const projectId = randomUUID();
const scope = { kind: "project" as const, organizationId, projectId };
const userId = "benchmark";
const count = Number(process.env.IAM_BENCH_ITERATIONS ?? 5);
assert.ok(Number.isInteger(count) && count > 0);
async function measure(work: () => Promise<unknown>) {
  await work();
  const times = [];
  for (let i = 0; i < count; i++) {
    const start = performance.now();
    await work();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  return Number(times[Math.floor(times.length / 2)]!.toFixed(3));
}

let previous = 0;
for (const size of [10, 50, 100, 500]) {
  const resources = Array.from({ length: size }, (_, i) => `project.item-${i}` as ResourceName);
  registerRbacContribution(`bench-${size}`, {
    resources: Object.fromEntries(
      resources
        .slice(previous)
        .map((name) => [name, { displayName: name, description: "Benchmark" }]),
    ),
  });
  previous = size;
  const catalog = snapshotRbacCatalog();
  const snapshot = accessSnapshot(scope, {
    memberships: [{ membershipId: randomUUID(), organizationId, userId }],
    assignments: [{ assignmentId: randomUUID(), scope, userId, role: "bench" }],
    customRoles: [
      {
        scope,
        roleId: randomUUID(),
        name: "bench",
        permissions: resources.map((resource) => ({ resource, action: "admin" as const })),
      },
    ],
  });
  const checks = resources.map((resource) => ({
    userId,
    request: { scope, resource, action: "read" as const },
  }));
  const evaluator = await createEvaluator(snapshot, catalog);
  const generate = () =>
    new AuthorizationPolicy(snapshot, catalog).permissionsFor(userId, projectId);
  const context: ResolvedAdminAccessContext = {
    grant: {
      id: crypto.randomUUID(),
      scopes: ["openid"],
      expiresAt: Date.now() + 600000,
      expirySource: "grant",
    },
    user: { id: userId, name: "Benchmark" },
    sessionId: randomUUID(),
    organizationId,
    project: { id: projectId, name: "demo", displayName: "Demo", organizationId },
    permissions: await generate(),
    isOrganizationOwner: false,
  };
  assert.equal(context.permissions.length, 3 * size);
  const requestId = randomUUID();
  const token = signer.sign(context, requestId);
  const claims = verifier.verify(token);
  assert.deepEqual(claims.permissions, context.permissions);
  const [header, payload, signature] = token.split(".");
  const { catalogFingerprint: _fingerprint, ...body } = JSON.parse(
    Buffer.from(payload!, "base64url").toString(),
  );
  // Size of the previous expanded shape, with identical values and signature length.
  const expandedBytes =
    header!.length +
    2 +
    signature!.length +
    Buffer.from(JSON.stringify({ ...body, schemaVersion: 2, ...context })).toString("base64url")
      .length;
  console.log(
    JSON.stringify({
      size,
      triples: context.permissions.length,
      expandedBytes,
      signedBytes: token.length,
      iterations: count,
      medianMs: {
        initialize: await measure(() => createEvaluator(snapshot, catalog)),
        single: await measure(() => evaluator.allows(checks[0]!)),
        batch: await measure(() => evaluator.allowsMany(checks)),
        coldPermissions: await measure(generate),
        sign: await measure(async () => signer.sign(context, requestId)),
        verify: await measure(async () => verifier.verify(token)),
      },
    }),
  );
}
