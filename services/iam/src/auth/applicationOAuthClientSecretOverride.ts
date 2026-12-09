import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Rotation overlap for confidential OAuth clients.
 *
 * OAuth Provider 1.7.30 compares the presented secret with the single stored
 * `clientSecret` hash. After a rotation IAM keeps the replaced hash valid for a
 * short window. When IAM has already verified that the presented secret
 * matches that previous hash, it runs the protocol request inside this scope
 * and the scoped adapter exposes the previous hash as `clientSecret` for that
 * one client only. Nothing is persisted and other clients are unaffected.
 */
export interface ApplicationOAuthClientSecretOverride {
  applicationId: string;
  clientId: string;
  clientSecretHash: string;
}

const storage = new AsyncLocalStorage<ApplicationOAuthClientSecretOverride>();

export function runWithApplicationOAuthClientSecretOverride<T>(
  override: ApplicationOAuthClientSecretOverride,
  callback: () => Promise<T>,
): Promise<T> {
  return storage.run(Object.freeze({ ...override }), callback);
}

export function resolveApplicationOAuthClientSecretOverride(
  applicationId: string,
  clientId: unknown,
): string | null {
  const override = storage.getStore();
  if (
    !override ||
    override.applicationId !== applicationId ||
    typeof clientId !== "string" ||
    override.clientId !== clientId
  ) {
    return null;
  }
  return override.clientSecretHash;
}
