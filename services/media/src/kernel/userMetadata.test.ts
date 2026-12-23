import { expect, test } from "@jest/globals";
import { isBoundedObject, isUnsafeKey, validUserMeta } from "./userMetadata.js";

test("user JSON is bounded and independent of system fields", () => {
  expect(validUserMeta({ alt: "label", data: [{ color: "red" }] })).toBe(true);
  for (const key of [
    "access",
    "ownerId",
    "private_owner",
    "api_key",
    "token",
    "isProcessed",
    "__proto__",
  ]) {
    expect(validUserMeta({ nested: [{ [key]: true }] })).toBe(false);
  }
  expect(
    validUserMeta(Object.fromEntries(Array.from({ length: 257 }, (_, i) => ["field" + i, i]))),
  ).toBe(false);
  expect(validUserMeta({ description: "a".repeat(65536) })).toBe(false);
  expect(validUserMeta({ n: Infinity })).toBe(false);
  expect(validUserMeta([])).toBe(false);
});

test("provider JSON may describe the provider but not hold credentials", () => {
  expect(isBoundedObject({ id: 27, provider: "eu", keyframes: 1 }, isUnsafeKey)).toBe(true);
  for (const key of ["access_token", "accessKeyId", "Private-Key", "cookies", "constructor"]) {
    expect(isBoundedObject({ nested: [{ [key]: "x" }] }, isUnsafeKey)).toBe(false);
  }
  const limits = { depth: 2, keys: 2, bytes: 64 };
  expect(isBoundedObject({ a: { b: 1 } }, isUnsafeKey, limits)).toBe(true);
  expect(isBoundedObject({ a: { b: {} } }, isUnsafeKey, limits)).toBe(false);
  expect(isBoundedObject({ a: 1, b: 2, c: 3 }, isUnsafeKey, limits)).toBe(false);
  expect(isBoundedObject({ a: "x".repeat(64) }, isUnsafeKey, limits)).toBe(false);
});
