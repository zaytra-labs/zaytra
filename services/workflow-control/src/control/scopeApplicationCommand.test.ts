import { test } from "node:test";
import assert from "node:assert/strict";
import { scopeApplicationCommand } from "./scopeApplicationCommand.js";

test("observation cannot mix workflows from API and worker applications", () => {
  const input = {
    type: "list_workflows" as const,
    body: { sort_desc: false, application_name: "wrong", limit: 100 },
  };
  const scoped = scopeApplicationCommand(input, "zaytra--api");
  assert.deepEqual(scoped.body, { sort_desc: false, application_name: "zaytra--api", limit: 100 });
  assert.equal(input.body.application_name, "wrong");
});
