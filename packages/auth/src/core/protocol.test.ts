import { describe, expect, it } from "vitest";
import { safeReturnUrl } from "./protocol.js";

describe("safeReturnUrl", () => {
  it("keeps local paths with their query and fragment", () => {
    expect(safeReturnUrl("/account?tab=security#devices")).toBe("/account?tab=security#devices");
  });

  it("falls back for addresses outside the application", () => {
    for (const value of ["//evil.test", "https://evil.test", "/\\evil.test", "/%2F%2Fevil.test"]) {
      expect(safeReturnUrl(value, "/home")).toBe("/home");
    }
  });

  it("falls back for raw and encoded control characters", () => {
    for (const value of ["/a\nb", "/%0a/foo", "/foo%0d%0aSet-Cookie:x", "/%7f"]) {
      expect(safeReturnUrl(value, "/home")).toBe("/home");
    }
  });
});
