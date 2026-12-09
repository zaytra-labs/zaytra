import type {
  ApplicationOAuthClientCredentials,
  ApplicationOAuthClientRepository,
} from "../repositories/ApplicationOAuthClientRepository.js";
import { OAuthClientSecretCodec } from "./OAuthClientSecretCodec.js";

export interface ApplicationOAuthBasicCredentials {
  clientId: string;
  clientSecret: string;
}

export interface AuthenticatedApplicationOAuthClient {
  credentials: ApplicationOAuthClientCredentials;
  /** `previous` means the secret replaced by the latest rotation, still inside its window. */
  secretMatch: "current" | "previous";
  /** Hash that matched the presented secret. */
  matchedSecretHash: string;
}

/**
 * IAM-side `client_secret_basic` authentication for confidential clients.
 *
 * Used where IAM must trust the caller before Better Auth runs: the headless
 * sign-in API and the end-user IP header on the token endpoint. Hashes are
 * compared through `OAuthClientSecretCodec`, the same contract OAuth Provider
 * 1.7.30 uses, and every rejection reason collapses to `null`.
 */
export class ApplicationOAuthClientAuthenticator {
  constructor(
    private readonly clients: Pick<ApplicationOAuthClientRepository, "findCredentials">,
    private readonly codec: OAuthClientSecretCodec = new OAuthClientSecretCodec(),
    private readonly now: () => Date = () => new Date(),
  ) {}

  async authenticateConfidential(
    applicationId: string,
    authorizationHeader: string | undefined,
  ): Promise<AuthenticatedApplicationOAuthClient | null> {
    const basic = parseBasicClientCredentials(authorizationHeader);
    if (!basic) {
      return null;
    }
    const credentials = await this.clients.findCredentials(applicationId, basic.clientId);
    if (
      !credentials ||
      credentials.public ||
      credentials.tokenEndpointAuthMethod !== "client_secret_basic" ||
      credentials.clientId !== basic.clientId ||
      credentials.applicationId !== applicationId
    ) {
      return null;
    }
    if (
      credentials.clientSecretHash &&
      this.codec.verify(basic.clientSecret, credentials.clientSecretHash)
    ) {
      return {
        credentials,
        secretMatch: "current",
        matchedSecretHash: credentials.clientSecretHash,
      };
    }
    if (
      credentials.previousClientSecretHash &&
      credentials.previousClientSecretExpiresAt &&
      credentials.previousClientSecretExpiresAt.getTime() > this.now().getTime() &&
      this.codec.verify(basic.clientSecret, credentials.previousClientSecretHash)
    ) {
      return {
        credentials,
        secretMatch: "previous",
        matchedSecretHash: credentials.previousClientSecretHash,
      };
    }
    return null;
  }

  /** Confidential first-party client explicitly allowed to use the headless API. */
  async authenticateHeadless(
    applicationId: string,
    authorizationHeader: string | undefined,
  ): Promise<AuthenticatedApplicationOAuthClient | null> {
    const authenticated = await this.authenticateConfidential(applicationId, authorizationHeader);
    if (
      !authenticated ||
      !authenticated.credentials.headlessEnabled ||
      !authenticated.credentials.skipConsent
    ) {
      return null;
    }
    return authenticated;
  }
}

/**
 * Parse `Authorization: Basic` the way OAuth Provider 1.7.30 does: the client id and secret are
 * form-url-decoded after base64 decoding (RFC 6749 section 2.3.1).
 */
export function parseBasicClientCredentials(
  header: string | undefined,
): ApplicationOAuthBasicCredentials | null {
  if (!header) {
    return null;
  }
  const match = /^Basic +([A-Za-z0-9+/]+=*)$/iu.exec(header);
  if (!match) {
    return null;
  }
  const decoded = Buffer.from(match[1]!, "base64").toString("utf8");
  const separator = decoded.indexOf(":");
  if (separator < 1) {
    return null;
  }
  const clientId = formUrlDecode(decoded.slice(0, separator));
  const clientSecret = formUrlDecode(decoded.slice(separator + 1));
  if (
    !clientId ||
    !clientSecret ||
    clientId.length > 512 ||
    clientSecret.length > 1024 ||
    clientId.includes("\0") ||
    clientSecret.includes("\0")
  ) {
    return null;
  }
  return { clientId, clientSecret };
}

function formUrlDecode(value: string): string {
  return new URLSearchParams(`v=${value}`).get("v") ?? "";
}
