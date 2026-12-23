import {
  APPLICATION_OAUTH_GRANT_TYPES,
  APPLICATION_OAUTH_RESPONSE_TYPES,
  oauthScopes,
  APPLICATION_OAUTH_TOKEN_ENDPOINT_AUTH_METHODS as TOKEN_ENDPOINT_AUTH_METHODS,
  hasExactStringValues,
} from "../../../auth/applicationOAuthPolicy.js";

/**
 * Validate plugin metadata against IAM protocol policy, then publish the
 * endpoints that IAM actually exposes to clients.
 */
export async function enforceApplicationOAuthMetadata(
  response: Response,
  input: {
    kind: "platform" | "application";
    issuer: string;
    oidc: boolean;
  },
): Promise<Response> {
  if (response.status !== 200) {
    return response;
  }

  let metadata: Record<string, unknown>;
  try {
    const parsed = await response.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Metadata response is not an object");
    }
    metadata = parsed as Record<string, unknown>;
  } catch {
    throw new Error("Application OAuth metadata response is invalid");
  }

  const { issuer, kind } = input;
  const scopes = oauthScopes(kind);
  const methods = kind === "platform" ? ["client_secret_basic"] : [...TOKEN_ENDPOINT_AUTH_METHODS];
  const expectedEndpoints: Record<string, string> = {
    issuer,
    token_endpoint: `${issuer}/oauth2/token`,
    jwks_uri: `${issuer}/jwks`,
    introspection_endpoint: `${issuer}/oauth2/introspect`,
    revocation_endpoint: `${issuer}/oauth2/revoke`,
    ...(input.oidc
      ? {
          userinfo_endpoint: `${issuer}/oauth2/userinfo`,
        }
      : {}),
  };
  for (const [field, expected] of Object.entries(expectedEndpoints)) {
    if (metadata[field] !== expected) {
      throw new Error(`Application OAuth metadata field "${field}" conflicts with IAM policy`);
    }
  }
  if (metadata.registration_endpoint !== undefined) {
    throw new Error("Application OAuth metadata unexpectedly advertises DCR");
  }
  if (
    !hasExactStringValues(metadata.scopes_supported, scopes) ||
    !hasExactStringValues(metadata.grant_types_supported, APPLICATION_OAUTH_GRANT_TYPES) ||
    !hasExactStringValues(metadata.response_types_supported, APPLICATION_OAUTH_RESPONSE_TYPES) ||
    !hasExactStringValues(metadata.code_challenge_methods_supported, ["S256"])
  ) {
    throw new Error("Application OAuth metadata protocol policy is invalid");
  }
  const advertisedAuthMethods = metadata.token_endpoint_auth_methods_supported;
  if (!hasExactStringValues(advertisedAuthMethods, methods)) {
    throw new Error("Application OAuth metadata client authentication policy is invalid");
  }

  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.set("content-type", "application/json; charset=utf-8");
  const ownedMetadata: Record<string, unknown> = {
    ...expectedEndpoints,
    zaytra_headless_transaction_endpoint: issuer + "/headless/v1/transactions",
    scopes_supported: [...scopes],
    grant_types_supported: [...APPLICATION_OAUTH_GRANT_TYPES],
    response_types_supported: [...APPLICATION_OAUTH_RESPONSE_TYPES],
    token_endpoint_auth_methods_supported: methods,
    introspection_endpoint_auth_methods_supported: methods.filter((method) => method !== "none"),
    revocation_endpoint_auth_methods_supported: methods,
    zaytra_revocation_token_types_supported: ["refresh_token"],
    code_challenge_methods_supported: ["S256"],
  };
  for (const name of [
    "claims_supported",
    "subject_types_supported",
    "id_token_signing_alg_values_supported",
  ]) {
    const value = metadata[name];
    if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
      ownedMetadata[name] = value;
    }
  }
  if (metadata.authorization_response_iss_parameter_supported === true) {
    ownedMetadata.authorization_response_iss_parameter_supported = true;
  }

  return new Response(JSON.stringify(ownedMetadata), {
    status: 200,
    headers,
  });
}
