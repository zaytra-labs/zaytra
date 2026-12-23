import { describe, expect, it } from "@jest/globals";
import {
  ACCOUNT_OPERATIONS,
  AccountError,
  accountCommand,
  isAccountOperationAvailable,
} from "../auth/accountCommands.js";
import { authMethodPolicy } from "../auth/authMethods.js";
import { createEffectiveApplicationAuthRouteManifest } from "../auth/applicationAuthRouteManifest.js";
import { ACCOUNT_SCOPES } from "../auth/applicationOAuthPolicy.js";

function policy(kind: "platform" | "application") {
  return authMethodPolicy(
    kind,
    {
      registrationMode: "open",
      emailVerificationRequired: false,
      passwordSignInEnabled: true,
      passwordSignUpEnabled: true,
      passwordResetEnabled: true,
      emailOtpSignInEnabled: true,
      emailOtpSignUpEnabled: true,
      phoneOtpSignInEnabled: false,
      phoneOtpSignUpEnabled: false,
    },
    { verification: true, reset: true, emailOtp: true, sms: false },
    [],
  );
}

function rejects(run: () => unknown) {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(AccountError);
    expect((error as AccountError).code).toBe("invalid_request");
    return;
  }
  throw new Error("The command was accepted");
}

describe("account self-service operations", () => {
  it("requires the profile scope only for the profile operation", () => {
    expect(ACCOUNT_SCOPES).toContain("account.profile.write");
    expect(ACCOUNT_OPERATIONS["profile/update"].scope).toBe("account.profile.write");
    expect(ACCOUNT_OPERATIONS["password/set"].scope).toBe("account.credentials.write");
  });

  it("publishes the profile operation only in application realms", () => {
    const route = (kind: "platform" | "application", operation: string) =>
      createEffectiveApplicationAuthRouteManifest(policy(kind)).allowedRoutes.some(
        (entry) => entry.method === "POST" && entry.path === "/headless/v1/account/" + operation,
      );
    expect(isAccountOperationAvailable("platform", "profile/update")).toBe(false);
    expect(isAccountOperationAvailable("application", "profile/update")).toBe(true);
    expect(route("application", "profile/update")).toBe(true);
    expect(route("platform", "profile/update")).toBe(false);
    expect(route("platform", "password/set")).toBe(true);
    expect(route("application", "password/set")).toBe(true);
    // Two-step verification belongs to platform users.
    expect(isAccountOperationAvailable("application", "two-factor/enable")).toBe(false);
    expect(isAccountOperationAvailable("platform", "two-factor/enable")).toBe(true);
    expect(route("application", "two-factor/enable")).toBe(false);
    expect(route("platform", "two-factor/enable")).toBe(true);
  });

  it("validates a new password with the realm policy", () => {
    const application = policy("application");
    const { minLength } = application.methods.password;
    expect(
      accountCommand(application, "password/set", { newPassword: "x".repeat(minLength) }),
    ).toEqual({ operation: "password/set", newPassword: "x".repeat(minLength) });
    rejects(() =>
      accountCommand(application, "password/set", { newPassword: "x".repeat(minLength - 1) }),
    );
    rejects(() =>
      accountCommand(application, "password/set", {
        newPassword: "x".repeat(minLength),
        currentPassword: "unexpected",
      }),
    );
  });

  it("trims names, requires a first name and allows clearing the last name", () => {
    const application = policy("application");
    expect(
      accountCommand(application, "profile/update", { firstName: " Anna ", lastName: null }),
    ).toEqual({ operation: "profile/update", firstName: "Anna", lastName: null });
    rejects(() =>
      accountCommand(application, "profile/update", { firstName: " ", lastName: null }),
    );
    rejects(() => accountCommand(application, "profile/update", { lastName: "Lee" }));
    rejects(() =>
      accountCommand(application, "profile/update", { firstName: "A".repeat(81), lastName: null }),
    );
    rejects(() =>
      accountCommand(application, "profile/update", { firstName: "Anna", lastName: "" }),
    );
  });
});
