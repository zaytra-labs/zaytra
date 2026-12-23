import { describe, expect, it } from "vitest";
import { createPasswordSchema } from "@/domains/profile/modals/change-password-modal/schema";
import { PLATFORM_PASSWORD_POLICY } from "../password-policy";

const { minLength, maxLength } = PLATFORM_PASSWORD_POLICY;
const changePasswordSchema = createPasswordSchema("change");

describe("Admin password policy", () => {
  it.each([minLength - 1, minLength, maxLength, maxLength + 1])(
    "uses the platform bounds for a password change with %i characters",
    (length) => {
      const password = "a".repeat(length);
      const allowed = length >= minLength && length <= maxLength;
      expect(
        changePasswordSchema.safeParse({
          currentPassword: "old",
          newPassword: password,
          confirmPassword: password,
        }).success,
      ).toBe(allowed);
    },
  );

  it("allows a shorter existing credential while rejecting an empty one", () => {
    const change = (currentPassword: string) =>
      changePasswordSchema.safeParse({
        currentPassword,
        newPassword: "a".repeat(minLength),
        confirmPassword: "a".repeat(minLength),
      }).success;
    expect(change("old")).toBe(true);
    expect(change("")).toBe(false);
  });
});
