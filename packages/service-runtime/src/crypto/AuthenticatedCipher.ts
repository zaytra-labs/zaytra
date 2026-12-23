import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";
import { isSandbox } from "@zaytra/service-config";

const FORMAT = "v2";

/**
 * The single authenticated encryption primitive and format of Zaytra services: AES-256-GCM with a
 * key per purpose derived from one master key (HKDF). Authenticated data binds each ciphertext to
 * its purpose and owner, so a ciphertext copied to another row, tenant or name fails to decrypt.
 * Lifecycle, lease and retention policies stay with the stores that use it.
 */
export class AuthenticatedCipher {
  private readonly keys = new Map<string, Buffer>();

  constructor(
    private readonly masterKey: Buffer,
    /** Separates key derivation of different services sharing a master key. */
    private readonly domain: string,
  ) {}

  /**
   * Reads the master key from the environment; only sandbox uses a development key so local stacks
   * work without configuration.
   */
  static fromEnvironment(
    variable: string,
    domain: string,
    environment: string | undefined,
  ): AuthenticatedCipher {
    const master =
      process.env[variable] ??
      (environment !== undefined && isSandbox({ environment })
        ? `zaytra-development-${domain}-secret-key`
        : "");
    if (!master) {
      throw new Error(`${variable}_REQUIRED`);
    }
    return new AuthenticatedCipher(Buffer.from(master, "utf8"), domain);
  }

  seal(purpose: string, plaintext: string, binding: readonly string[]): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key(purpose), iv);
    cipher.setAAD(authenticatedData(purpose, binding));
    const data = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    return [
      FORMAT,
      iv.toString("base64url"),
      cipher.getAuthTag().toString("base64url"),
      data.toString("base64url"),
    ].join(".");
  }

  /** Opens only the current format; there is no fallback for earlier ciphertexts. */
  open(purpose: string, sealed: string, binding: readonly string[]): string {
    const [format, iv, tag, data] = sealed.split(".");
    if (format !== FORMAT || !iv || !tag || !data) {
      throw new Error("CIPHERTEXT_INVALID");
    }
    const decipher = createDecipheriv(
      "aes-256-gcm",
      this.key(purpose),
      Buffer.from(iv, "base64url"),
    );
    decipher.setAAD(authenticatedData(purpose, binding));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(data, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  }

  /** Keyed fingerprint for identity and idempotency; it never reveals or verifies the value. */
  fingerprint(purpose: string, value: string, binding: readonly string[]): string {
    return createHmac("sha256", this.key(`fingerprint:${purpose}`))
      .update(authenticatedData(purpose, binding))
      .update(value, "utf8")
      .digest("hex");
  }

  private key(purpose: string): Buffer {
    let key = this.keys.get(purpose);
    if (!key) {
      key = Buffer.from(
        hkdfSync(
          "sha256",
          this.masterKey,
          `zaytra-${this.domain}`,
          `${this.domain}:${purpose}`,
          32,
        ),
      );
      this.keys.set(purpose, key);
    }
    return key;
  }
}

function authenticatedData(purpose: string, binding: readonly string[]): Buffer {
  return Buffer.from(JSON.stringify([purpose, ...binding]), "utf8");
}
