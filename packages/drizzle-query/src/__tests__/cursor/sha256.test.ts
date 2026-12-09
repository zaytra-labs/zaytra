import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { sha256 } from "../../cursor/sha256.js";
import { hashFilters } from "../../cursor/helpers.js";

describe("synchronous SHA-256", () => {
  it.each([
    ["", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
    ["abc", "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"],
    [
      "abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq",
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    ],
  ])("matches the published SHA-256 vector for %j", (input, expected) => {
    expect(sha256(input)).toBe(expected);
  });

  it.each([
    "Київ 🛍️",
    "a".repeat(55),
    "a".repeat(56),
    "a".repeat(63),
    "a".repeat(64),
    "a".repeat(65),
    "a".repeat(1000000),
  ])("matches Node crypto for UTF-8 and block boundaries (%#. case)", (input) => {
    expect(sha256(input)).toBe(createHash("sha256").update(input, "utf8").digest("hex"));
  });

  it("hashes the complete canonical UTF-8 representation", () => {
    const filters = {
      where: { z: ["Київ", { b: 2, a: 1 }], a: new Date("2026-01-01T00:00:00Z") },
      filters: { z: false, a: 7 },
    };
    const canonical =
      '{"filters":{"a":7,"z":false},"where":{"a":"2026-01-01T00:00:00.000Z","z":["Київ",{"a":1,"b":2}]}}';
    expect(hashFilters(filters)).toBe(createHash("sha256").update(canonical).digest("hex"));
  });

  it("detects changes in the middle and retains array order", () => {
    const make = (id: string) => ({
      first: "same".repeat(50),
      middle: { id },
      last: "same".repeat(50),
    });
    expect(hashFilters(make("id-a"))).not.toBe(hashFilters(make("id-b")));
    expect(hashFilters({ ids: [1, 2] })).not.toBe(hashFilters({ ids: [2, 1] }));
  });

  it("rejects cycles and functions rather than silently dropping them", () => {
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    expect(() => hashFilters(cycle)).toThrow("Cyclic");
    expect(() => hashFilters({ value: () => 1 })).toThrow("serializable");
  });
});
