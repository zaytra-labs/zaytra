import { EncryptJWT, jwtDecrypt } from "jose";
import { z } from "zod";
import { AuthError } from "../core/protocol.js";
import type { ResolvedAuthConfig } from "./config.js";

const type = "zaytra-auth-cookie-v1";
const maxHeaderBytes = 7168;
const maxCookieBytes = 3800;
const maxAttempts = 3;
export const sessionCookie = "zaytra_refresh";
export const attemptPrefix = "zaytra_attempt_";
export const passwordCookie = "zaytra_recovery";
export const emailCookie = "zaytra_email";
export const randomField = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
/**
 * Marks a browser that holds a session, for page guards such as the Next.js proxy: the refresh
 * cookie is scoped to the handler path and never reaches pages. It carries only the login ID.
 * Over HTTPS it uses the `__Host-` prefix, which a sibling subdomain cannot set.
 */
export function presenceCookie(config: Pick<ResolvedAuthConfig, "origin">) {
  return config.origin.startsWith("https:") ? "__Host-zaytra_session" : "zaytra_session";
}
export const presence = z.object({ loginId: randomField });
/** The refresh token of this device, the login it belongs to and its subject. */
export const login = z.object({
  token: z.string().min(1),
  loginId: randomField,
  subject: z.string().min(1).max(256).optional(),
  /** Without offline access (`token` is `none`): the ID token that lets sign-out end the session. */
  idToken: z.string().min(1).max(2048).optional(),
});
export const attempt = z.object({
  startedAt: z.number().int().nonnegative(),
  nonce: randomField,
  verifier: randomField,
  state: randomField,
  channel: z.enum(["headless", "recovery", "reverification"]),
  /** The user agreed to stay signed in: only then does the attempt request offline access. */
  consent: z.boolean().optional(),
  /** Reverification: the login that this attempt refreshes. */
  loginId: randomField.optional(),
  /** Reverification: the identifiers of the signed-in user; steps may use only these. */
  identity: z
    .object({ email: z.string().max(320).optional(), phone: z.string().max(32).optional() })
    .optional(),
  transaction: z
    .string()
    .regex(/^[\w.-]+$/)
    .optional(),
  returnUrl: z.string(),
});
export type Attempt = z.infer<typeof attempt>;
export const proof = z.object({ ticket: z.string().min(1).max(2048) });

const byteLength = (value: string) => new TextEncoder().encode(value).byteLength;

/**
 * The cookie changes of one request. The browser carries the whole encrypted state: the refresh
 * token, sign-in attempts and one-time proofs never reach browser JavaScript.
 */
export class AuthCookies {
  private readonly values = new Map<string, string>();
  private readonly changes = new Map<string, string>();
  private readonly presence: string;

  constructor(
    private readonly config: ResolvedAuthConfig,
    header: string,
  ) {
    this.presence = presenceCookie(config);
    const ambiguous = new Set<string>();
    let bytes = 0;
    for (const pair of header.split(";")) {
      const index = pair.indexOf("=");
      if (index < 1) {
        continue;
      }
      const name = pair.slice(0, index).trim();
      if (!name.startsWith("zaytra_") && name !== this.presence) {
        continue;
      }
      // Only this handler's cookies count: the application may carry large cookies of its own.
      bytes += byteLength(pair);
      if (this.values.has(name)) {
        // A shadowing cookie from another path or a subdomain must not select the state. The
        // state is treated as absent, so sign-out and a new sign-in still answer and clear it.
        ambiguous.add(name);
      }
      this.values.set(name, pair.slice(index + 1).trim());
    }
    if (bytes > maxHeaderBytes * 2) {
      throw new AuthError("INVALID_REQUEST", 431);
    }
    for (const name of ambiguous) {
      this.clear(name);
    }
  }

  private audience(name: string) {
    return this.config.origin + this.config.basePath + "#" + this.config.clientId + "/" + name;
  }

  has(name: string) {
    return this.values.has(name);
  }

  names() {
    return [...this.values.keys()];
  }

  async read<T>(name: string, schema: z.ZodType<T>) {
    const value = this.values.get(name);
    if (!value) {
      return null;
    }
    try {
      if (value.length > maxCookieBytes) {
        throw new Error("Cookie too large");
      }
      const { payload } = await jwtDecrypt(
        value,
        ({ kid }) => {
          const key = kid && this.config.cookieKeys.get(kid);
          if (!key) {
            throw new Error("Unknown cookie key");
          }
          return key;
        },
        {
          typ: type,
          issuer: this.config.issuer,
          audience: this.audience(name),
          keyManagementAlgorithms: ["dir"],
          contentEncryptionAlgorithms: ["A256GCM"],
          requiredClaims: ["exp", "iat"],
          maxTokenAge:
            name === sessionCookie || name === this.presence ? this.config.maxSessionAge : 1800,
        },
      );
      return { data: schema.parse(payload.data), expiresAt: payload.exp! };
    } catch {
      this.clear(name);
      return null;
    }
  }

  private serialize(name: string, value: string, age: number) {
    const secure = this.config.origin.startsWith("https:") ? "; Secure" : "";
    const path = name === this.presence ? "/" : this.config.basePath;
    return (
      name + "=" + value + "; Path=" + path + "; HttpOnly; SameSite=Lax; Max-Age=" + age + secure
    );
  }

  clear(name: string) {
    this.values.delete(name);
    this.changes.set(name, this.serialize(name, "", 0));
    if (name === sessionCookie) {
      this.clear(this.presence);
    }
  }

  /** Whether the presence cookie names a live login. Never throws: guards fail closed. */
  async signedIn() {
    return (await this.read(this.presence, presence)) !== null;
  }

  private headerBytes(exclude?: string) {
    let bytes = 0;
    for (const [key, data] of this.values) {
      if (key !== exclude) {
        bytes += byteLength(key + "=" + data + "; ");
      }
    }
    return bytes;
  }

  private async reserveAttempt(addedBytes: number) {
    const valid: { name: string; startedAt: number }[] = [];
    for (const name of this.values.keys()) {
      if (
        !name.startsWith(attemptPrefix) ||
        !randomField.safeParse(name.slice(attemptPrefix.length)).success
      ) {
        continue;
      }
      const entry = await this.read(name, attempt);
      if (entry) {
        valid.push({ name, startedAt: entry.data.startedAt });
      }
    }
    // Starting another sign-in after Back must still work, so a new attempt evicts the oldest.
    // A live session and one-time proofs are never evicted.
    valid.sort((a, b) => a.startedAt - b.startedAt);
    while (valid.length >= maxAttempts || this.headerBytes() + addedBytes > maxHeaderBytes) {
      const oldest = valid.shift();
      if (!oldest) {
        break;
      }
      this.clear(oldest.name);
    }
  }

  async set(name: string, data: object, expiresAt: number) {
    const kid = this.config.activeKey;
    const value = await new EncryptJWT({ data })
      .setProtectedHeader({ alg: "dir", enc: "A256GCM", typ: type, kid })
      .setIssuer(this.config.issuer)
      .setAudience(this.audience(name))
      .setIssuedAt()
      .setExpirationTime(expiresAt)
      .encrypt(this.config.cookieKeys.get(kid)!);
    const age = Math.floor(expiresAt - Date.now() / 1000);
    if (age <= 0) {
      throw new AuthError("TRANSACTION_EXPIRED");
    }
    const header = this.serialize(name, value, age);
    const bytes = byteLength(header);
    if (bytes > maxCookieBytes) {
      throw new AuthError("INVALID_REQUEST", 431);
    }
    if (name.startsWith(attemptPrefix) && !this.values.has(name)) {
      await this.reserveAttempt(bytes);
    }
    if (this.headerBytes(name) + bytes > maxHeaderBytes) {
      throw new AuthError("INVALID_REQUEST", 431);
    }
    this.values.set(name, value);
    this.changes.set(name, header);
    if (name === sessionCookie && "loginId" in data) {
      await this.set(this.presence, { loginId: (data as { loginId: string }).loginId }, expiresAt);
    }
  }

  apply(response: Response) {
    for (const header of this.changes.values()) {
      response.headers.append("Set-Cookie", header);
    }
    return response;
  }
}
