import assert from "node:assert/strict";
import { test } from "node:test";
import { E164_PATTERN, parseE164Phone } from "./index.js";

test("accepts valid E.164 numbers", () => {
  assert.deepEqual(parseE164Phone("+380671234567"), { e164: "+380671234567", country: "UA" });
  assert.deepEqual(parseE164Phone(" +14155552671 "), { e164: "+14155552671", country: "US" });
});

test("rejects national formats and numbers outside the numbering plan", () => {
  for (const value of ["0671234567", "+38 067 123 45 67", "+380000000000", "+0123456789", ""]) {
    assert.equal(parseE164Phone(value), null, value);
  }
});

test("E164_PATTERN is syntactic only", () => {
  assert.equal(E164_PATTERN.test("+380000000000"), true);
  for (const value of ["+12345", "380671234567", "+0671234567", "+3806712345678901"]) {
    assert.equal(E164_PATTERN.test(value), false, value);
  }
});
