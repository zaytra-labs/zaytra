import type { OAuthOptions, Scope } from "@better-auth/oauth-provider";
import { readApplicationOAuthClientPolicyMetadata } from "./applicationOAuthPolicy.js";

type OAuthClaimsOptions = Pick<
  OAuthOptions<Scope[]>,
  "customAccessTokenClaims" | "customIdTokenClaims" | "customUserInfoClaims"
>;

export function createApplicationOAuthClaimsPolicy(input: {
  applicationId: string;
  resource: string;
}): OAuthClaimsOptions {
  const assertUserScope = (user: Record<string, unknown> | null | undefined) => {
    if (!user || typeof user.id !== "string" || user.applicationId !== input.applicationId) {
      throw new Error("OAuth token user is outside the application realm");
    }
  };

  return {
    customAccessTokenClaims: ({ user, resources, metadata, referenceId }) => {
      assertUserScope(user);
      if (resources?.some((resource) => resource !== input.resource)) {
        throw new Error("OAuth token resource is outside the application realm");
      }
      const clientPolicy = readApplicationOAuthClientPolicyMetadata(metadata, {
        applicationId: input.applicationId,
        resource: input.resource,
      });
      if (typeof referenceId !== "string" || !referenceId) {
        throw new Error("OAuth token family reference is missing");
      }
      return {
        application_id: input.applicationId,
        actor_type: "application_user",
        client_id: clientPolicy.clientId,
        token_family_id: referenceId,
      };
    },
    customIdTokenClaims: ({ user, scopes, metadata }) => {
      assertUserScope(user);
      readApplicationOAuthClientPolicyMetadata(metadata, {
        applicationId: input.applicationId,
        resource: input.resource,
      });
      return {
        application_id: input.applicationId,
        actor_type: "application_user",
        ...(user.syntheticEmail === true ? { email: undefined, email_verified: undefined } : {}),
        ...phoneClaims(user, scopes),
      };
    },
    customUserInfoClaims: ({ user, scopes }) => {
      assertUserScope(user);
      return {
        ...(user.syntheticEmail === true ? { email: undefined, email_verified: undefined } : {}),
        ...phoneClaims(user, scopes),
      };
    },
  };
}

/**
 * The confirmed phone of the user with the `profile` scope: a phone-only user
 * has no email claim, so the client shows and fills the phone instead.
 */
function phoneClaims(
  user: Record<string, unknown>,
  scopes: readonly string[],
): { phone_number?: string; phone_number_verified?: true } {
  if (
    !scopes.includes("profile") ||
    typeof user.phoneNumber !== "string" ||
    !user.phoneNumber ||
    user.phoneNumberVerified !== true
  ) {
    return {};
  }
  return { phone_number: user.phoneNumber, phone_number_verified: true };
}
