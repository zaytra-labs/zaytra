import { symmetricEncrypt, symmetricDecrypt } from "better-auth/crypto";
import { hkdfSync } from "node:crypto";
import type { AuthRealm } from "../auth/AuthScope.js";
import type { ApplicationAuthKeyring } from "./ApplicationAuthKeyring.js";

export type AuthSecretPurpose =
  | "rate-limit"
  | "account-connections"
  | "headless-password-reset"
  | "headless-email-verification"
  | "security-audit";

/** A new realm owned by the same application never inherits its predecessor's keys. */
export class ApplicationAuthSecretService {
  constructor(private readonly keyring: ApplicationAuthKeyring) {}

  deriveRealmSecret(realm: Pick<AuthRealm, "id" | "kind">, keyVersion: number): string {
    return this.derive(realm, keyVersion, "better-auth");
  }

  derivePurposeSecret(realm: AuthRealm, keyVersion: number, purpose: AuthSecretPurpose): string {
    return this.derive(realm, keyVersion, purpose);
  }

  /** Rotate the provider envelope along with IAM's row-bound encryption before retiring the old root. */
  async reencryptSigningKey(
    realm: Pick<AuthRealm, "id" | "kind">,
    rowId: string,
    envelope: string,
    targetVersion: number,
  ) {
    const context = { realmId: realm.id, model: "jwks", rowId, field: "privateKey" } as const;
    const wrapped: unknown = JSON.parse(this.keyring.decrypt(envelope, context));
    if (typeof wrapped !== "string") {
      throw new Error("Invalid encrypted provider signing key");
    }
    const encrypted = await this.reencryptProviderValue(realm, wrapped, targetVersion);
    return this.keyring.encrypt(JSON.stringify(encrypted), context, targetVersion);
  }

  async reencryptProviderValue(
    realm: Pick<AuthRealm, "id" | "kind">,
    wrapped: string,
    targetVersion: number,
  ) {
    const keys = new Map(
      this.keyring.versions().map((version) => [version, this.deriveRealmSecret(realm, version)]),
    );
    const key = { keys, currentVersion: targetVersion };
    const data = await symmetricDecrypt({ key, data: wrapped });
    return symmetricEncrypt({ key, data });
  }

  private derive(
    realm: Pick<AuthRealm, "id" | "kind">,
    version: number,
    purpose: AuthSecretPurpose | "better-auth",
  ) {
    if (!realm.id) {
      throw new Error("Missing secret realm");
    }
    const context = JSON.stringify(["zaytra:iam:auth:v1", realm.kind, realm.id, version, purpose]);
    return this.keyring.withRootKey(version, (rootKey) =>
      Buffer.from(hkdfSync("sha256", rootKey, Buffer.alloc(0), context, 32)).toString("base64url"),
    );
  }
}
