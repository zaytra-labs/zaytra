import { readFileSync } from "node:fs";
import { expect, it } from "@jest/globals";
import { opsSchema } from "../api/graphql-ops/server.js";

function contract(name: string) {
  const path = new URL("../../../../scripts/" + name + "-graphql-contract.json", import.meta.url);
  return JSON.parse(readFileSync(path, "utf8")).roots;
}

it("SC-op69 exposes exactly the IAM roots of the Ops inventory", () => {
  const tenant = contract("admin");
  const inventory: Record<string, { owner: string }> = contract("ops");
  const expected = Object.fromEntries(
    Object.entries(inventory).filter(([, entry]) => entry.owner === "iam"),
  );
  const roots: string[] = [];
  for (const root of [opsSchema.getQueryType()!, opsSchema.getMutationType()!]) {
    for (const field of Object.values(root.getFields())) {
      if (field.name === "_service") {
        continue;
      }
      const name = root.name + "." + field.name;
      roots.push(name);
      expect(tenant[name]).toBeUndefined();
      expect(expected[name]).toMatchObject({
        owner: "iam",
        args: field.args.map((arg) => arg.name + ":" + String(arg.type)).join(", "),
        type: String(field.type),
      });
    }
  }
  expect(roots.sort()).toEqual(Object.keys(expected).sort());
});
