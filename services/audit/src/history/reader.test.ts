import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test from "node:test";
import { isolatedPostgres, postgresTestUrl } from "../../../../scripts/testing/postgres.js";
import { closedHour, key } from "./model.js";
import { journal } from "./reader.js";

const window = closedHour("primary", "2024-01-02T03:00:00.000Z");
const at = "2024-01-02T03:30:00.123456Z";
const digest = "d".repeat(64);

test(
  "SC-h8pv SC-h8ex preserves the original projection and retires only named expired receipts",
  { skip: !postgresTestUrl },
  async () => {
    const db = await isolatedPostgres("audit");
    const client = await db.pool.connect();
    try {
      const insert = async (id: string, instance = "primary", expired = true) =>
        client.query(
          `
        INSERT INTO audit.platform_audit_entries
          (instance_id,caller,action_id,digest,actor_id,mode,source,role_snapshot,action,target,reason,
           result,recorded_at,retain_until)
        VALUES ($1,'iam',$2,$3,'private-operator','OPERATOR','OPERATOR',
          '{"role":"SUPPORT","roleEpoch":2}', 'operators.accessDenied','user:private-subject',
          'private support ticket','DENIED',$4,now()+CASE WHEN $5 THEN interval '-1 day' ELSE interval '1 day' END)
      `,
          [instance, id, digest, at, expired],
        );
      const refused = randomUUID();
      const protectedId = randomUUID();
      await insert(refused);
      await insert(refused, "other");
      await insert(protectedId, "primary", false);
      const eventId = randomUUID();
      const attemptId = randomUUID();
      const appendPhase = (id: string, phase: string) =>
        client.query(
          `
        INSERT INTO audit.platform_audit_entries
          (instance_id,caller,action_id,digest,actor_id,mode,source,role_snapshot,action,target,
           reason,result,recorded_at,security)
        VALUES ('primary','iam','iam:' || $1,$2,'anonymous','SYSTEM','SYSTEM','{}','sessions_revoke',
          'platform_auth_security','private context',$3,$4,$5::jsonb)
      `,
          [
            id,
            digest,
            phase === "started" ? "PENDING" : "ALLOWED",
            at,
            JSON.stringify({
              phase,
              eventId: id,
              attemptId,
              mode: "platform",
              schemaVersion: 1,
              outcome: phase === "started" ? "started" : "success",
              safeDiff: { channel: "headless" },
            }),
          ],
        );
      await appendPhase(eventId, "started");
      const before = await journal(client, window);
      const initial = before.accepted.find((r) => r.eventId === eventId)!;
      assert.deepEqual(before.unknown, [key(initial)]);
      assert.equal(before.accepted.length, 3);
      assert.equal(before.accepted.find((r) => r.eventId === refused)?.details.result, "DENIED");
      assert.doesNotMatch(JSON.stringify(before), /private|user:/);
      await appendPhase(randomUUID(), "result");
      const after = await journal(client, window);
      assert.deepEqual(after.unknown, []);
      assert.deepEqual(
        after.accepted.find((r) => r.eventId === eventId),
        initial,
      );
      const retire = async (id: string, value: string) =>
        Number(
          (
            await client.query("SELECT audit.retire_history('primary',$1::jsonb) AS count", [
              JSON.stringify([{ source: "iam", kind: "disclosure", id, digest: value }]),
            ])
          ).rows[0].count,
        );
      const late = randomUUID();
      await insert(late);
      assert.equal(await retire(refused, "0".repeat(64)), 0);
      assert.equal(await retire(protectedId, digest), 0);
      assert.equal(await retire(refused, digest), 1);
      const final = await journal(client, window);
      assert.ok(final.accepted.some((r) => r.eventId === late));
      assert.ok(!final.accepted.some((r) => r.eventId === refused));
      assert.equal((await journal(client, { ...window, instance: "other" })).accepted.length, 1);
    } finally {
      client.release();
      await db.close();
    }
  },
);

test(
  "SC-h8pv exports access operation references and links a redacted summary only once",
  { skip: !postgresTestUrl },
  async () => {
    const db = await isolatedPostgres("audit");
    const client = await db.pool.connect();
    try {
      const org = randomUUID();
      const eventId = "a".repeat(32);
      const linked = "b".repeat(32);
      await client.query(
        `
        INSERT INTO audit.audit_entries
          (instance_id, event_id, organization_id, scope_type, command_id, group_id, origin,
           event_sequence, event_type, subject_type, subject_id, aggregate_type, aggregate_id,
           action, command, actor_type, source_service, correlation_id, schema_version,
           occurred_at, history_at, recorded_at, applications, record_digest)
        SELECT 'primary', id, $1, 'ORGANIZATION', 'private-command-' || origin, 'group', origin,
          1, 'organizationUpdated','Organization',$1,'Organization',$1,'UPDATE','organizationUpdate',
          'SYSTEM','iam','private-correlation',1,$4,$4,$4,'[]',$5
        FROM (VALUES ($2::text,'organization'),($3::text,'instance')) AS x(id,origin)
      `,
        [org, eventId, linked, at, digest],
      );
      await client.query(
        `INSERT INTO audit.audit_operations
        (event_id,position,operation_type,action,target_type,target_id,changes)
        VALUES ($1,3,'memberRoleChange','UPDATE','OrganizationMember','private-member',
          '[{"path":"private-field"}]')`,
        [eventId],
      );
      await client.query(
        `INSERT INTO audit.platform_audit_entries
        (instance_id,caller,action_id,digest,actor_id,mode,source,role_snapshot,action,target,
         reason,result,organization_id,recorded_at,applied_at,fact)
        VALUES ('primary','iam','fact:private-action',$1,'private-actor','OPERATOR','OPERATOR','{}',
          'changeOperatorRole','private-target','private reason','ALLOWED',$2,$3,$3,$4::jsonb)`,
        [
          digest,
          org,
          at,
          JSON.stringify({ eventId: linked, platform: { tenantVisible: true }, eventSequence: 1 }),
        ],
      );
      const { accepted, unknown } = await journal(client, window);
      assert.equal(accepted.length, 2);
      assert.deepEqual(unknown, []);
      const role = accepted.find((r) => r.eventId === eventId)!.details.accessChanges![0]!;
      assert.equal(role.type, "memberRoleChange");
      assert.equal(role.position, 3);
      assert.match(role.targetRef!, /^[a-f0-9]{64}$/);
      assert.deepEqual(accepted.find((r) => r.eventId === linked)!.details.tenantSummary, {
        actorType: "SYSTEM",
        scope: "ORGANIZATION",
        organizationId: org,
      });
      assert.doesNotMatch(JSON.stringify(accepted), /private/);
    } finally {
      client.release();
      await db.close();
    }
  },
);

/** Stands in for the AWS CLI: versioned objects with a retention lock in a local directory. */
const storageCli = `#!${process.execPath}
const fs = require("node:fs");
const path = require("node:path");
const [, operation, ...args] = process.argv.slice(2);
const option = (name) => args[args.indexOf("--" + name) + 1];
const bucket = path.join(process.env.AWS_TEST_DIRECTORY, option("bucket"));
if (fs.existsSync(bucket + ".offline")) {
  console.error("storage is offline");
  process.exit(1);
}
fs.mkdirSync(bucket, { recursive: true });
const file = (key) => path.join(bucket, encodeURIComponent(key));
let output;
if (operation === "put-object") {
  fs.copyFileSync(option("body"), file(option("key")));
  output = { VersionId: "v1" };
} else if (operation === "list-object-versions") {
  output = {
    Versions: fs
      .readdirSync(bucket)
      .map(decodeURIComponent)
      .filter((key) => key.startsWith(option("prefix")))
      .map((Key) => ({ Key, VersionId: "v1", Size: fs.statSync(file(Key)).size })),
  };
} else {
  const body = fs.readFileSync(file(option("key")));
  const { mtime } = fs.statSync(file(option("key")));
  fs.writeFileSync(args.at(-1), body);
  output = {
    VersionId: "v1",
    ObjectLockMode: "COMPLIANCE",
    LastModified: mtime.toISOString(),
    ObjectLockRetainUntilDate: new Date(mtime.getTime() + 10 * 86400000).toISOString(),
    ChecksumSHA256: require("node:crypto").createHash("sha256").update(body).digest("base64"),
  };
}
console.log(JSON.stringify(output));
`;

test(
  "SC-h8pr an expired record stays while its protected copy is unreadable and is recovered later",
  { skip: !postgresTestUrl },
  async () => {
    const db = await isolatedPostgres("audit");
    const directory = await mkdtemp(join(tmpdir(), "audit-storage-"));
    try {
      const bin = join(directory, "bin");
      const objects = join(directory, "objects");
      await mkdir(bin);
      await mkdir(objects);
      await writeFile(join(bin, "aws"), storageCli, { mode: 0o755 });
      const storage = {
        PATH: bin + delimiter + process.env.PATH,
        AWS_TEST_DIRECTORY: objects,
        HISTORY_INSTANCE: "primary",
        HISTORY_BUCKET: "evidence",
        HISTORY_REPORT_BUCKET: "reports",
        HISTORY_BUCKET_OWNER: "000000000000",
        HISTORY_RETENTION_DAYS: "1",
      };
      const url = db.pool.options.connectionString!;
      const databases = {
        HISTORY_AUDIT_URL: url,
        HISTORY_EVENTS_URL: url,
        HISTORY_IAM_URL: url,
        HISTORY_OPERATIONS_URL: url,
        HISTORY_RETENTION_URL: url,
      };
      const job = (env: Record<string, string>, ...args: string[]) =>
        new Promise<{ failed: boolean; output: Record<string, unknown>[] }>((resolve) => {
          execFile(
            process.execPath,
            ["--conditions=zaytra-source", "--import", "tsx", "src/history/cli.ts", ...args],
            { env },
            (error, stdout) =>
              resolve({
                failed: error !== null,
                output: stdout
                  .split("\n")
                  .filter(Boolean)
                  .map((line) => JSON.parse(line)),
              }),
          );
        });
      // The other owners have nothing to report for this hour.
      for (const owner of ["iam", "operations"]) {
        await db.pool.query(`CREATE SCHEMA ${owner};
          CREATE TABLE ${owner}.applied_commands (command_id text, command text, group_id text,
            organization_id text, occurred_at timestamptz, application_sequence text, positions int[])`);
      }
      await db.pool.query(`CREATE TABLE public.audit_publications (source text, event_id text,
        digest text, occurred_at text, published_at timestamptz, event_sequence int, instance_id text)`);
      const id = randomUUID();
      await db.pool.query(
        `INSERT INTO audit.platform_audit_entries
          (instance_id,caller,action_id,digest,actor_id,mode,source,role_snapshot,action,target,
           reason,result,recorded_at,retain_until)
         VALUES ('primary','iam',$1,$2,'operator','OPERATOR','OPERATOR','{}',
           'operators.accessDenied','user:subject','support ticket','DENIED',$3,now()-interval '1 day')`,
        [id, digest, at],
      );
      const read = async () => {
        const client = await db.pool.connect();
        try {
          return (await journal(client, window)).accepted;
        } finally {
          client.release();
        }
      };
      const [original] = await read();
      assert.equal(original!.eventId, id);

      const exported = await job({ ...storage, ...databases }, "export", window.from);
      assert.equal(exported.failed, false, JSON.stringify(exported.output));

      const outage = join(objects, "evidence.offline");
      await writeFile(outage, "");
      const refused = await job({ ...storage, ...databases }, "retire", window.from);
      assert.equal(refused.failed, true);
      assert.equal(
        refused.output.some((line) => "retired" in line),
        false,
      );
      assert.deepEqual(await read(), [original]);

      await rm(outage);
      // The reader has access to the protected storage only, not to a service database.
      const recovered = await job(storage, "inspect", window.from, id);
      assert.equal(recovered.failed, false, JSON.stringify(recovered.output));
      assert.deepEqual(recovered.output.find((line) => "row" in line)?.row, original);
      const retired = await job({ ...storage, ...databases }, "retire", window.from);
      assert.equal(retired.output.at(-1)?.retired, 1, JSON.stringify(retired.output));
      assert.deepEqual(await read(), []);
    } finally {
      await rm(directory, { recursive: true, force: true });
      await db.close();
    }
  },
);
