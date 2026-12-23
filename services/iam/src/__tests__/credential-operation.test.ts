import { describe, expect, it } from "@jest/globals";
import { runWithRequestState } from "@better-auth/core/context";
import { beginCredentialOperation, credentialOperation } from "../auth/credentialOperation.js";

describe("OTP request validation", () => {
  it.each([
    ["/email-otp/send-verification-otp", { type: "sign-in" }],
    ["/email-otp/send-verification-otp", { email: "user@example.test", type: "other" }],
    ["/sign-in/email-otp", { email: 123 }],
    ["/phone-number/send-otp", undefined],
    ["/phone-number/verify", { phoneNumber: "" }],
  ] as const)("returns a client error for an invalid proof request at %s", async (path, body) => {
    await expect(beginCredentialOperation("realm", path, body)).rejects.toMatchObject({
      statusCode: 400,
      status: "BAD_REQUEST",
    });
  });
});

describe("Nested credential operations", () => {
  it("SC-7zrq never replaces a pending sign-in with a nested reset in the same request state", async () => {
    await runWithRequestState(new WeakMap(), async () => {
      await beginCredentialOperation("realm", "/sign-in/email", {});
      await expect(beginCredentialOperation("realm", "/reset-password", {})).rejects.toThrow(
        "Nested credential operation",
      );
      expect((await credentialOperation("realm"))?.kind).toBe("passwordLogin");
    });
  });
});
