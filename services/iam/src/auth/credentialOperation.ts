import { defineRequestState, hasRequestState } from "@better-auth/core/context";
import { APIError } from "better-auth/api";
import { BetterAuthError } from "@better-auth/core/error";

type Otp = { purpose: "email_otp" | "phone_otp"; address: string };
export interface CredentialOperation {
  realmId: string;
  kind:
    | "factorLogin"
    | "factorDisable"
    | "passwordLogin"
    | "requestReset"
    | "reset"
    | "issueOtp"
    | "verifyOtp"
    | "unlink";
  otp?: Otp;
  enrolledUserId?: string;
  owner?: { userId: string; version: number; email: string; credentialId?: string };
  consumed?: { userId: string | null; version: number | null; identifier: string };
}

const operation = defineRequestState<CredentialOperation | undefined>(() => undefined);

export async function credentialOperation(realmId: string) {
  if (!(await hasRequestState())) {
    return;
  }
  const active = await operation.get();
  if (active && active.realmId !== realmId) {
    throw new BetterAuthError("Credential realm changed");
  }
  return active;
}

// Only the public HTTP boundary knows the routes. The adapter receives typed intent
// and records the observed owner or consumed proof on the same request.
const routes = new Map<string, { kind: CredentialOperation["kind"]; purpose?: Otp["purpose"] }>([
  ["/two-factor/verify-totp", { kind: "factorLogin" }],
  ["/two-factor/verify-backup-code", { kind: "factorLogin" }],
  ["/two-factor/disable", { kind: "factorDisable" }],
  ["/sign-in/email", { kind: "passwordLogin" }],
  ["/request-password-reset", { kind: "requestReset" }],
  ["/reset-password", { kind: "reset" }],
  ["/unlink-account", { kind: "unlink" }],
  ["/email-otp/send-verification-otp", { kind: "issueOtp", purpose: "email_otp" }],
  ["/sign-in/email-otp", { kind: "verifyOtp", purpose: "email_otp" }],
  ["/phone-number/send-otp", { kind: "issueOtp", purpose: "phone_otp" }],
  ["/phone-number/verify", { kind: "verifyOtp", purpose: "phone_otp" }],
]);

export function issuesProof(path: string) {
  const kind = routes.get(path)?.kind;
  return kind === "requestReset" || kind === "issueOtp";
}

export async function beginCredentialOperation(
  realmId: string,
  path: string,
  body: Record<string, unknown> | undefined,
) {
  const route = routes.get(path);
  if (!route) {
    return;
  }
  // Better Auth reuses the caller's request state for a nested endpoint call. Replacing
  // the caller's operation would skip its pending credential checks, so refuse instead.
  if ((await hasRequestState()) && (await operation.get())) {
    throw new BetterAuthError("Nested credential operation");
  }
  const { kind, purpose } = route;
  if (purpose === "email_otp") {
    if (
      typeof body?.email !== "string" ||
      !body.email.trim() ||
      (kind === "issueOtp" && body.type !== "sign-in")
    ) {
      throw new APIError("BAD_REQUEST", { message: "Invalid email proof" });
    }
    return operation.set({ realmId, kind, otp: { purpose, address: body.email.toLowerCase() } });
  }
  if (purpose === "phone_otp") {
    if (typeof body?.phoneNumber !== "string" || !body.phoneNumber.trim()) {
      throw new APIError("BAD_REQUEST", { message: "Invalid phone proof" });
    }
    return operation.set({ realmId, kind, otp: { purpose, address: body.phoneNumber } });
  }
  return operation.set({ realmId, kind });
}
