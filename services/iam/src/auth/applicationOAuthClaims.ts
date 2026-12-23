import { OAuthInvariantError } from "./OAuthInvariantError.js";
import type { AuthRealm } from "./AuthScope.js";
import { platformBinding } from "./platformBootstrap.js";
import { confirmAccessGrant } from "./exchangeContext.js";
import type { OAuthOptions, Scope } from "@better-auth/oauth-provider";
import { readApplicationOAuthClientPolicyMetadata } from "./applicationOAuthPolicy.js";

type OAuthClaimsOptions = Pick<
  OAuthOptions<Scope[]>,
  "extensions" | "customIdTokenClaims" | "customUserInfoClaims"
>;

export function createRealmOAuthClaimsPolicy(
  realm: AuthRealm,
  resource: string,
): OAuthClaimsOptions {
  function assertUserScope(user: Record<string, unknown> | null | undefined) {
    if (
      !user ||
      typeof user.id !== "string" ||
      user.realmId !== realm.id ||
      (realm.kind === "application" && user.applicationId !== realm.applicationId)
    ) {
      throw new OAuthInvariantError("OAuth user is outside the current realm");
    }
  }
  function clientId(metadata: Record<string, unknown> | undefined) {
    return realm.kind === "platform"
      ? platformBinding(realm).clientId
      : readApplicationOAuthClientPolicyMetadata(metadata, {
          applicationId: realm.applicationId,
          resource,
        }).clientId;
  }
  const actor =
    realm.kind === "platform"
      ? { actor_type: "platform_user" }
      : { actor_type: "application_user", application_id: realm.applicationId };
  function profile(user: Record<string, unknown>, scopes: readonly string[]) {
    return {
      ...(user.syntheticEmail === true ? { email: undefined, email_verified: undefined } : {}),
      ...phoneClaims(user, scopes),
    };
  }
  return {
    extensions: [
      {
        claims: {
          async accessToken(input) {
            if (input.grantType === undefined && input.ctx.path === "/oauth2/introspect") {
              // IAM owns introspection. An opaque provider read never proves issuance.
              return {};
            }
            assertUserScope(input.user);
            if (input.client.clientId !== clientId(input.metadata)) {
              throw new OAuthInvariantError("Invalid OAuth client");
            }
            const grantId = confirmAccessGrant(realm.id, input);
            return { ...actor, token_family_id: grantId };
          },
        },
      },
    ],
    customIdTokenClaims: ({ user, scopes, metadata }) => {
      assertUserScope(user);
      clientId(metadata);
      return { ...actor, ...profile(user, scopes) };
    },
    customUserInfoClaims: ({ user, scopes }) => {
      assertUserScope(user);
      // Better Auth drops undefined overrides before merging with the standard userinfo
      // claims. Replace both values, then omit the null fields in the provider's after hook.
      const claims = { ...phoneClaims(user, scopes), ...nameClaims(user, scopes) };
      return user.syntheticEmail === true
        ? { ...claims, email: null, email_verified: null }
        : claims;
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

/**
 * The stored first and last name with the `profile` scope. The provider would split the display
 * name at its last space instead, which drops a single first name and breaks multi-word names.
 * A missing part is null, and the userinfo after hook omits it.
 */
function nameClaims(
  user: Record<string, unknown>,
  scopes: readonly string[],
): { given_name?: string | null; family_name?: string | null } {
  if (!scopes.includes("profile")) {
    return {};
  }
  const part = (value: unknown) =>
    typeof value === "string" && value.trim() ? value.trim() : null;
  return { given_name: part(user.firstName), family_name: part(user.lastName) };
}
