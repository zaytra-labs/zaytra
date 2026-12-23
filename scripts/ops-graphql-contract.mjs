import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSchema } from "graphql";

const read = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const { roots } = JSON.parse(read("scripts/ops-graphql-contract.json"));
const admin = buildSchema(read("infra/federation/supergraph-admin.graphql"), {
  assumeValidSDL: true,
});
const extra = read("services/operations/src/api/graphql-ops/schema/limits.graphql");
const billing = read("services/billing/src/api/graphql-ops/schema/billing.graphql");
const ops = buildSchema(
  read("services/iam/src/api/graphql-ops/schema/operator.graphql") +
    "\n" +
    [extra, billing].join("\n").replace(/type (Query|Mutation) /g, "extend type $1 "),
);
const actual = [];
for (const root of ["Query", "Mutation"]) {
  const fields = ops.getType(root).getFields();
  // SC-wi11. Adding an inventory entry must never turn
  // an automatic recovery operation into an operator API.
  assert.deepEqual(
    Object.keys(fields).filter(
      (name) => name !== "cancelOperatorInvitation" && /resume|cancel/i.test(name),
    ),
    [],
  );
  const tenant = admin.getType(root).getFields();
  for (const [name, field] of Object.entries(fields)) {
    const key = root + "." + name;
    actual.push(key);
    assert.equal(tenant[name], undefined, key);
    const contract = roots[key];
    assert.equal(
      contract?.owner,
      buildSchema(billing).getType(root).getFields()[name]
        ? "billing"
        : buildSchema(extra).getType(root).getFields()[name]
          ? "operations"
          : "iam",
      key,
    );
    assert.ok(contract.access, key);
    assert.equal(String(field.type), contract.type, key);
    assert.equal(field.args.map((arg) => arg.name + ":" + arg.type).join(", "), contract.args, key);
  }
}
assert.deepEqual(actual.sort(), Object.keys(roots).sort());
