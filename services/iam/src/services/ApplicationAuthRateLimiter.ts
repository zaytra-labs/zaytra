import { createHmac } from "node:crypto";

export const APPLICATION_AUTH_RATE_LIMIT_PORT = Symbol.for(
  "zaytra.iam.application-auth-rate-limit-port",
);

export interface ApplicationAuthRateLimitConsumeInput {
  key: string;
  limit: number;
  windowSeconds: number;
}

export interface ApplicationAuthRateLimitConsumeResult {
  allowed: boolean;
  retryAfterSeconds?: number;
}

/** Production implementations must perform this operation atomically. */
export interface ApplicationAuthRateLimitPort {
  consume(
    input: ApplicationAuthRateLimitConsumeInput,
  ): Promise<ApplicationAuthRateLimitConsumeResult>;
  /**
   * Report whether a bucket still has room without consuming it. Used by
   * failure-only buckets; when absent those buckets are unavailable.
   */
  peek?(
    input: ApplicationAuthRateLimitConsumeInput,
  ): Promise<ApplicationAuthRateLimitConsumeResult>;
}

export class ApplicationAuthRateLimitError extends Error {
  constructor(
    public readonly statusCode: 429 | 503,
    public readonly retryAfterSeconds: number,
    public readonly oauthError: "slow_down" | "temporarily_unavailable",
  ) {
    super(
      statusCode === 429
        ? "Authentication request rate limit exceeded"
        : "Authentication request is temporarily unavailable",
    );
    this.name = "ApplicationAuthRateLimitError";
  }
}

interface LocalEntry {
  count: number;
  expiresAt: number;
}

/**
 * Single-process adapter for local development and E2E.
 * Staging and production must inject a shared atomic implementation.
 */
export class InMemoryApplicationAuthRateLimitAdapter implements ApplicationAuthRateLimitPort {
  private readonly entries = new Map<string, LocalEntry>();

  constructor(private readonly now: () => number = Date.now) {}

  async consume(
    input: ApplicationAuthRateLimitConsumeInput,
  ): Promise<ApplicationAuthRateLimitConsumeResult> {
    const now = this.now();
    const current = this.entries.get(input.key);
    if (!current || current.expiresAt <= now) {
      this.entries.set(input.key, {
        count: 1,
        expiresAt: now + input.windowSeconds * 1_000,
      });
      this.prune(now);
      return { allowed: true };
    }
    if (current.count >= input.limit) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((current.expiresAt - now) / 1_000)),
      };
    }
    current.count += 1;
    return { allowed: true };
  }

  async peek(
    input: ApplicationAuthRateLimitConsumeInput,
  ): Promise<ApplicationAuthRateLimitConsumeResult> {
    const now = this.now();
    const current = this.entries.get(input.key);
    if (!current || current.expiresAt <= now || current.count < input.limit) {
      return { allowed: true };
    }
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((current.expiresAt - now) / 1_000)),
    };
  }

  private prune(now: number): void {
    if (this.entries.size < 10_000) {
      return;
    }
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= now) {
        this.entries.delete(key);
      }
    }
  }
}

/**
 * Enforces the application-auth baseline policies. A shared port is used when present;
 * local buckets are only the documented tighter emergency mode.
 */
export class ApplicationAuthRateLimiter {
  private readonly emergency = new Map<string, LocalEntry>();

  constructor(
    private readonly port?: ApplicationAuthRateLimitPort,
    private readonly now: () => number = Date.now,
  ) {}

  async assertPlatformEmail(input: {
    realmId: string;
    operation: "request" | "confirm";
    ip: string;
    secret: string;
  }): Promise<void> {
    const ip = digest(input.secret, input.ip);
    await this.consume(
      [bucket(input, "platform-email:" + input.operation + ":ip", ip, 20, 60 * 60)],
      "required",
    );
  }

  async assertOperatorInvitation(input: {
    realmId: string;
    userId: string;
    secret: string;
  }): Promise<void> {
    await this.consume(
      [bucket(input, "operator-invitation:accept", digest(input.secret, input.userId), 5, 60)],
      "required",
    );
  }

  async assertAccountPassword(input: {
    realmId: string;
    userId: string;
    secret: string;
  }): Promise<void> {
    await this.consume(
      [bucket(input, "account:password", digest(input.secret, input.userId), 5, 60)],
      "required",
    );
  }

  async assertPasswordSignIn(input: {
    realmId: string;
    normalizedEmail: string;
    ip: string;
    secret: string;
  }): Promise<void> {
    const identity = digest(input.secret, input.normalizedEmail);
    const ip = digest(input.secret, input.ip);
    await this.consume(
      [
        bucket(input, "password-signin:identity", `${identity}:${ip}`, 5, 60),
        bucket(input, "password-signin:ip", ip, 30, 15 * 60),
      ],
      "required",
    );
  }

  async assertPasswordSignUp(input: {
    realmId: string;
    normalizedEmail: string;
    ip: string;
    secret: string;
  }): Promise<void> {
    const identity = digest(input.secret, input.normalizedEmail);
    const ip = digest(input.secret, input.ip);
    await this.consume(
      [
        bucket(input, "password-signup:identity", `${identity}:${ip}`, 5, 60),
        bucket(input, "password-signup:ip", ip, 30, 15 * 60),
      ],
      "required",
    );
  }

  async assertPasswordReset(input: {
    realmId: string;
    normalizedEmail: string;
    ip: string;
    secret: string;
  }): Promise<void> {
    const identity = digest(input.secret, input.normalizedEmail);
    const ip = digest(input.secret, input.ip);
    await this.consume(
      [
        bucket(input, "password-reset:identity-hour", `${identity}:${ip}`, 3, 60 * 60),
        bucket(input, "password-reset:ip-hour", ip, 20, 60 * 60),
        bucket(input, "password-reset:identity-day", `${identity}:${ip}`, 10, 24 * 60 * 60),
        // Rotating IPs must not multiply the emails one inbox receives.
        bucket(input, "password-reset:email-hour", identity, 5, 60 * 60),
        bucket(input, "password-reset:email-day", identity, 20, 24 * 60 * 60),
      ],
      "required",
    );
  }

  /** Separate from password reset: resending a verification email never blocks a reset. */
  async assertEmailVerificationResend(input: {
    realmId: string;
    normalizedEmail: string;
    ip: string;
    secret: string;
  }): Promise<void> {
    const identity = digest(input.secret, input.normalizedEmail);
    const ip = digest(input.secret, input.ip);
    await this.consume(
      [
        bucket(input, "email-verification-resend:identity-hour", `${identity}:${ip}`, 3, 60 * 60),
        bucket(input, "email-verification-resend:ip-hour", ip, 20, 60 * 60),
        bucket(input, "email-verification-resend:email-hour", identity, 5, 60 * 60),
        bucket(input, "email-verification-resend:email-day", identity, 20, 24 * 60 * 60),
      ],
      "required",
    );
  }

  async assertEmailOtpRequest(input: {
    realmId: string;
    normalizedEmail: string;
    ip: string;
    secret: string;
  }): Promise<void> {
    const identity = digest(input.secret, input.normalizedEmail);
    const ip = digest(input.secret, input.ip);
    const identityAndRequester = `${identity}:${ip}`;
    await this.consume(
      [
        bucket(input, "email-otp-request:cooldown", identityAndRequester, 1, 60),
        bucket(input, "email-otp-request:ip-burst", ip, 1, 1),
        bucket(input, "email-otp-request:identity-window", identity, 3, 15 * 60),
        bucket(input, "email-otp-request:identity-day", identity, 20, 24 * 60 * 60),
        bucket(input, "email-otp-request:ip-day", ip, 100, 24 * 60 * 60),
      ],
      "required",
    );
  }

  async assertEmailOtpVerify(input: {
    realmId: string;
    verificationId: string;
    ip: string;
    secret: string;
  }): Promise<void> {
    const verification = digest(input.secret, input.verificationId);
    const ip = digest(input.secret, input.ip);
    await this.consume(
      [
        bucket(input, "email-otp-verify:challenge", verification, 3, 5 * 60),
        bucket(input, "email-otp-verify:ip-window", ip, 10, 15 * 60),
      ],
      "required",
    );
  }

  async assertPhoneOtpRequest(input: {
    realmId: string;
    phoneNumber: string;
    ip: string;
    secret: string;
  }): Promise<void> {
    return this.assertEmailOtpRequest({
      realmId: input.realmId,
      normalizedEmail: input.phoneNumber,
      ip: input.ip,
      secret: input.secret,
    });
  }

  async assertPhoneOtpVerify(input: {
    realmId: string;
    phoneNumber: string;
    ip: string;
    secret: string;
  }): Promise<void> {
    return this.assertEmailOtpVerify({
      realmId: input.realmId,
      verificationId: `phone-otp-${input.phoneNumber}`,
      ip: input.ip,
      secret: input.secret,
    });
  }

  async assertToken(input: {
    realmId: string;
    clientId: string;
    ip: string;
    secret: string;
  }): Promise<void> {
    const subject = `${digest(input.secret, input.clientId)}:${digest(input.secret, input.ip)}`;
    await this.consume(
      [
        bucket(input, "oauth-token:minute", subject, 30, 60),
        bucket(input, "oauth-token:burst", subject, 10, 10),
      ],
      "fallback",
      5,
      10,
    );
  }

  /**
   * Identity-only buckets for callers that supply the end-user IP themselves
   * (headless BFF). IP-keyed buckets cannot bound a caller that controls the IP
   * value, so the identity is limited on its own as well.
   *
   * Password sign-in counts failed attempts only, so a stranger who knows an
   * email cannot lock its owner out with a burst of wrong passwords that
   * succeed for nobody: check with `assertPasswordSignInIdentityAvailable`
   * before the attempt and count with `recordPasswordSignInIdentityFailure`.
   */
  async assertPasswordSignInIdentityAvailable(input: {
    realmId: string;
    normalizedEmail: string;
    secret: string;
  }): Promise<void> {
    await this.peek(passwordSignInIdentityBucket(input));
  }

  async recordPasswordSignInIdentityFailure(input: {
    realmId: string;
    normalizedEmail: string;
    secret: string;
  }): Promise<void> {
    if (!this.port) {
      return;
    }
    try {
      await this.port.consume(passwordSignInIdentityBucket(input));
    } catch {
      // The next attempt's availability check fails closed on its own.
    }
  }

  /** Account creation attempts per email, independent of the forwarded IP. */
  async assertPasswordSignUpIdentity(input: {
    realmId: string;
    normalizedEmail: string;
    secret: string;
  }): Promise<void> {
    await this.consume(
      [
        bucket(
          input,
          "password-signup:identity-hour",
          digest(input.secret, input.normalizedEmail),
          20,
          60 * 60,
        ),
      ],
      "required",
    );
  }

  /** One-time code requests per email or phone, independent of the forwarded IP. */
  async assertOtpRequestIdentity(input: {
    realmId: string;
    channel: "email" | "phone";
    identity: string;
    secret: string;
  }): Promise<void> {
    await this.consume(
      [
        bucket(
          input,
          `${input.channel}-otp-request:identity-hour`,
          digest(input.secret, input.identity),
          10,
          60 * 60,
        ),
      ],
      "required",
    );
  }

  /** Whole-client ceiling for the headless API, independent of the forwarded IP. */
  async assertHeadlessClient(input: {
    realmId: string;
    clientId: string;
    secret: string;
  }): Promise<void> {
    await this.consume(
      [bucket(input, "headless:client", digest(input.secret, input.clientId), 600, 60)],
      "fallback",
      60,
      60,
    );
  }

  /** Social sign-in start per end-user IP. */
  async assertSocialStart(input: { realmId: string; ip: string; secret: string }): Promise<void> {
    await this.consume(
      [bucket(input, "social-start:ip", digest(input.secret, input.ip), 20, 60)],
      "fallback",
      5,
      60,
    );
  }

  /** Unauthenticated headless social browser navigations (launch/error) per peer IP. */
  async assertSocialNavigation(input: {
    realmId: string;
    ip: string;
    secret: string;
  }): Promise<void> {
    await this.consume(
      [bucket(input, "social-navigation:ip", digest(input.secret, input.ip), 30, 60)],
      "fallback",
      10,
      60,
    );
  }

  /** Distinct limits keep introspection traffic from exhausting revocation capacity. */
  async assertTokenManagement(input: {
    realmId: string;
    operation: "introspect" | "revoke";
    clientId: string;
    ip: string;
    secret: string;
  }): Promise<void> {
    const policy = "oauth-" + input.operation;
    const client = digest(input.secret, input.clientId);
    const peer = digest(input.secret, input.ip);
    await this.consume(
      [
        bucket(input, policy + ":client", client, 1200, 60),
        bucket(input, policy + ":minute", client + ":" + peer, 60, 60),
        bucket(input, policy + ":burst", client + ":" + peer, 10, 10),
      ],
      "fallback",
      5,
      10,
    );
  }

  /** Counts failed client authentications by peer IP across OAuth and Headless. */
  async assertClientAuthenticationFailure(input: {
    realmId: string;
    ip: string;
    secret: string;
  }): Promise<void> {
    await this.consume(
      [bucket(input, "client-auth:ip", digest(input.secret, input.ip), 20, 10 * 60)],
      "fallback",
      5,
      10 * 60,
    );
  }

  /**
   * Whole-client ceiling at the token endpoint for an authenticated
   * confidential client whose per-user buckets are keyed by the forwarded IP.
   */
  async assertTokenClient(input: {
    realmId: string;
    clientId: string;
    secret: string;
  }): Promise<void> {
    await this.consume(
      [bucket(input, "oauth-token:client", digest(input.secret, input.clientId), 1200, 60)],
      "fallback",
      120,
      60,
    );
  }

  /** Fail-closed availability check of a failure-only bucket. */
  private async peek(request: ApplicationAuthRateLimitConsumeInput): Promise<void> {
    if (!this.port?.peek) {
      throw new ApplicationAuthRateLimitError(503, 60, "temporarily_unavailable");
    }
    let result: ApplicationAuthRateLimitConsumeResult;
    try {
      result = await this.port.peek(request);
    } catch {
      throw new ApplicationAuthRateLimitError(503, 60, "temporarily_unavailable");
    }
    if (!result.allowed) {
      throw new ApplicationAuthRateLimitError(
        429,
        result.retryAfterSeconds ?? request.windowSeconds,
        "slow_down",
      );
    }
  }

  private async consume(
    requests: readonly ApplicationAuthRateLimitConsumeInput[],
    availability: "required" | "fallback",
    emergencyLimit = 1,
    emergencyWindowSeconds = 60,
  ): Promise<void> {
    if (this.port) {
      try {
        for (const request of requests) {
          const result = await this.port.consume(request);
          if (!result.allowed) {
            throw new ApplicationAuthRateLimitError(
              429,
              result.retryAfterSeconds ?? request.windowSeconds,
              "slow_down",
            );
          }
        }
        return;
      } catch (error) {
        if (error instanceof ApplicationAuthRateLimitError) {
          throw error;
        }
        if (availability === "required") {
          throw new ApplicationAuthRateLimitError(503, 60, "temporarily_unavailable");
        }
      }
    } else if (availability === "required") {
      throw new ApplicationAuthRateLimitError(503, 60, "temporarily_unavailable");
    }

    const emergencyKey = `emergency:${requests.map((item) => item.key).join(":")}`;
    const now = this.now();
    const current = this.emergency.get(emergencyKey);
    if (!current || current.expiresAt <= now) {
      this.emergency.set(emergencyKey, {
        count: 1,
        expiresAt: now + emergencyWindowSeconds * 1_000,
      });
      this.prune(now);
      return;
    }
    if (current.count >= emergencyLimit) {
      throw new ApplicationAuthRateLimitError(
        429,
        Math.max(1, Math.ceil((current.expiresAt - now) / 1_000)),
        "slow_down",
      );
    }
    current.count += 1;
  }

  private prune(now: number): void {
    if (this.emergency.size < 10_000) {
      return;
    }
    for (const [key, value] of this.emergency) {
      if (value.expiresAt <= now) {
        this.emergency.delete(key);
      }
    }
  }
}

function passwordSignInIdentityBucket(input: {
  realmId: string;
  normalizedEmail: string;
  secret: string;
}): ApplicationAuthRateLimitConsumeInput {
  return bucket(
    input,
    "password-signin:identity-failures-hour",
    digest(input.secret, input.normalizedEmail),
    20,
    60 * 60,
  );
}

function bucket(
  input: { realmId: string; secret: string },
  policy: string,
  subject: string,
  limit: number,
  windowSeconds: number,
): ApplicationAuthRateLimitConsumeInput {
  return {
    key: digest(
      input.secret,
      `zaytra:iam:auth-rate-limit:v2:${input.realmId}:${policy}:${subject}`,
    ),
    limit,
    windowSeconds,
  };
}

function digest(secret: string, value: string): string {
  return createHmac("sha256", secret).update(value, "utf8").digest("base64url");
}
