import assert from "node:assert/strict";
import { test } from "node:test";
import { assertMetricContract } from "../src/contracts.js";
import { metricLabelSchemas } from "../src/metric-schemas.js";

test("all registered metrics are allowed by the contract at startup", () => {
  for (const [name, labels] of Object.entries(metricLabelSchemas)) {
    assert.doesNotThrow(() => assertMetricContract(name, labels), name);
  }
});
