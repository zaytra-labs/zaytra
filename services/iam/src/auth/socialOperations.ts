import { z } from "zod";
import { signInProviders } from "./authMethods.js";
import type { AuthRealmRuntime } from "./AuthRealmFactory.js";
import {
  callAuthProvider,
  readBetterAuthRedirect,
  readBetterAuthErrorCode,
} from "./AuthOperations.js";
import { isFreshApplicationSession } from "./applicationAuthSessionPolicy.js";
import {
  APPLICATION_AUTH_PROVIDER_NAMES,
  type ApplicationAuthProviderName,
} from "./applicationSocialProviders.js";
import type { ApplicationAuthAuditReasonCategory } from "../services/ApplicationAuthAuditService.js";

/** Audit reason of a Better Auth account link/unlink error code. */
export function mapBetterAuthAccountError(code: string | null): ApplicationAuthAuditReasonCategory {
  switch (code?.toUpperCase()) {
    case "SESSION_NOT_FRESH":
      return "session_not_fresh";
    case "FAILED_TO_UNLINK_LAST_ACCOUNT":
      return "last_login_method";
    case "ACCOUNT_NOT_FOUND":
      return "invalid_request";
    case "LINKING_DIFFERENT_EMAILS_NOT_ALLOWED":
      return "email_mismatch";
    case "LINKING_FAILED":
      return "linking_failed";
    default:
      return "unknown";
  }
}

export function socialProviderEnabled(
  runtime: AuthRealmRuntime,
  provider: ApplicationAuthProviderName,
) {
  return runtime.policy.methods.social.some((item) => item.provider === provider);
}

export function linkDenial(
  runtime: AuthRealmRuntime,
  provider: ApplicationAuthProviderName,
  createdAt: string,
  verified: boolean,
) {
  if (!socialProviderEnabled(runtime, provider)) {
    return "provider_disabled";
  }
  if (!isFreshApplicationSession(createdAt)) {
    return "session_not_fresh";
  }
  if (!verified) {
    return "verification_required";
  }
  return null;
}

type SocialRequest =
  | { action: "sign_in"; oauthQuery: string; callbackURL?: string; errorCallbackURL?: string }
  | { action: "account_link"; callbackURL: string; createdAt: string; verified: boolean };

export async function beginSocialRedirect(
  runtime: AuthRealmRuntime,
  headers: Headers,
  provider: ApplicationAuthProviderName,
  step: SocialRequest,
): Promise<
  | { ok: true; response: Response; location: string }
  | { ok: false; reason: ApplicationAuthAuditReasonCategory }
> {
  if (!socialProviderEnabled(runtime, provider)) {
    return { ok: false, reason: "provider_disabled" };
  }
  if (step.action === "account_link") {
    const reason = linkDenial(runtime, provider, step.createdAt, step.verified);
    if (reason) {
      return { ok: false, reason };
    }
  }
  try {
    const response =
      step.action === "sign_in"
        ? await callAuthProvider(runtime, headers, "/sign-in/social", {
            provider,
            oauth_query: step.oauthQuery,
            callbackURL: step.callbackURL,
            errorCallbackURL: step.errorCallbackURL,
          })
        : await callAuthProvider(runtime, headers, "/link-social?disableRefresh=true", {
            provider,
            callbackURL: step.callbackURL,
            errorCallbackURL: step.callbackURL,
          });
    const location = await readBetterAuthRedirect(response);
    if (!location) {
      return {
        ok: false,
        reason: mapBetterAuthAccountError(await readBetterAuthErrorCode(response)),
      };
    }
    return { ok: true, response, location };
  } catch {
    return { ok: false, reason: "linking_failed" };
  }
}

const linkedAccounts = z.array(z.object({ id: z.string().min(1), providerId: z.string().min(1) }));

async function readAccounts(runtime: AuthRealmRuntime, headers: Headers) {
  try {
    const response = await runtime.auth.handler(
      new Request(`${runtime.issuer}/list-accounts?disableRefresh=true`, {
        headers,
        redirect: "manual",
      }),
    );
    if (!response.ok) {
      return null;
    }
    return linkedAccounts.parse(await response.json());
  } catch {
    return null;
  }
}

/** Keep internal account row IDs out of the public connection descriptors. */
export async function listConnections(runtime: AuthRealmRuntime, headers: Headers) {
  const rows = await readAccounts(runtime, headers);
  if (!rows) {
    return null;
  }
  return APPLICATION_AUTH_PROVIDER_NAMES.flatMap((provider) => {
    const count = rows.filter(({ providerId }) => providerId === provider).length;
    const enabled = socialProviderEnabled(runtime, provider);
    if (!count && !enabled) {
      return [];
    }
    let status: "connected" | "not_connected" | "conflict" = "not_connected";
    if (count === 1) {
      status = "connected";
    }
    if (count > 1) {
      status = "conflict";
    }
    return [{ provider, enabled, status }];
  });
}

/** Disabled providers may still be removed, provided another usable sign-in method remains. */
export async function unlinkConnection(
  runtime: AuthRealmRuntime,
  headers: Headers,
  provider: ApplicationAuthProviderName,
  createdAt: string,
): Promise<ApplicationAuthAuditReasonCategory> {
  if (!isFreshApplicationSession(createdAt)) {
    return "session_not_fresh";
  }
  const accounts = await readAccounts(runtime, headers);
  if (!accounts) {
    return "unknown";
  }
  const matches = accounts.filter((a) => a.providerId === provider);
  if (matches.length !== 1) {
    return matches.length === 0 ? "invalid_request" : "account_conflict";
  }
  const enabled = signInProviders(runtime.policy);
  const usable = accounts.some(
    ({ providerId }) => providerId !== provider && enabled.has(providerId),
  );
  if (!usable) {
    return "last_login_method";
  }
  try {
    const response = await callAuthProvider(
      runtime,
      headers,
      "/unlink-account?disableRefresh=true",
      { accountId: matches[0]!.id },
    );
    if (response.ok) {
      return "success";
    }
    if (response.status >= 500) {
      return "unknown";
    }
    return mapBetterAuthAccountError(await readBetterAuthErrorCode(response));
  } catch {
    return "unknown";
  }
}
