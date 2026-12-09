import { getServiceConfig } from "@zaytra/service-config";
import { AuthenticatedCipher } from "@zaytra/service-runtime";

/** Every ciphertext names what it protects; a key per purpose keeps them apart. */
export type AppsCipherPurpose =
  "installation-secret" | "staged-secret" | "secret-ingress" | "receiver-token";

/**
 * Apps-owned purposes over the shared authenticated cipher. Authenticated data binds a ciphertext
 * to its purpose and owner (installation, secret name, handle, actor), so copying a ciphertext to
 * another row or installation fails to decrypt.
 */
export class AppsCipher {
  constructor(private readonly cipher: AuthenticatedCipher) {}

  static fromEnvironment(): AppsCipher {
    return new AppsCipher(
      AuthenticatedCipher.fromEnvironment(
        "APPS_SECRET_MASTER_KEY",
        "apps",
        getServiceConfig("apps").global.environment,
      ),
    );
  }

  seal(purpose: AppsCipherPurpose, plaintext: string, binding: readonly string[]): string {
    return this.cipher.seal(purpose, plaintext, binding);
  }

  open(purpose: AppsCipherPurpose, sealed: string, binding: readonly string[]): string {
    return this.cipher.open(purpose, sealed, binding);
  }

  /** Keyed fingerprint for idempotency content; it never reveals or verifies the plaintext. */
  fingerprint(value: string, binding: readonly string[]): string {
    return this.cipher.fingerprint("secret", value, binding);
  }
}
