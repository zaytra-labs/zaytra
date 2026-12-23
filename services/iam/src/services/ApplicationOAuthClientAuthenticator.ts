import type { AuthRealm } from "../auth/AuthScope.js";
import type {
  ApplicationOAuthClientCredentials,
  ApplicationOAuthClientRepository,
} from "../repositories/ApplicationOAuthClientRepository.js";
import { OAuthClientSecretCodec } from "./OAuthClientSecretCodec.js";

export interface ApplicationOAuthBasicCredentials {
  clientId: string;
  clientSecret: string;
}

export interface ProtocolClient {
  clientId: string;
  // Only public application clients can use an endpoint without a secret.
  authentication: AuthenticatedApplicationOAuthClient | null;
}

export interface AuthenticatedApplicationOAuthClient {
  credentials: ApplicationOAuthClientCredentials;
  /** `previous` means the secret replaced by the latest rotation, still inside its window. */
  secretMatch: "current" | "previous";
}

/**
 * Authenticate headless callers and OAuth protocol requests before invoking the provider.
 * The same registered method and client identity govern rate limits, resource checks and grants.
 * Hashes use the provider's secret codec. All rejected credentials return `null`.
 */
export class ApplicationOAuthClientAuthenticator {
  constructor(
    private readonly clients: Pick<ApplicationOAuthClientRepository, "findCredentials">,
    private readonly codec: OAuthClientSecretCodec = new OAuthClientSecretCodec(),
  ) {}

  async authenticateConfidential(
    realm: AuthRealm,
    authorizationHeader: string | undefined,
  ): Promise<AuthenticatedApplicationOAuthClient | null> {
    const basic = parseBasicClientCredentials(authorizationHeader);
    if (!basic) {
      return null;
    }
    return this.authenticateSecret(realm, basic, "client_secret_basic");
  }

  /** Select the client's registered method before any token or grant lookup. */
  async authenticateProtocol(
    realm: AuthRealm,
    header: string | undefined,
    form: URLSearchParams,
  ): Promise<ProtocolClient | null> {
    const ids = form.getAll("client_id");
    const secrets = form.getAll("client_secret");
    if (ids.length > 1 || secrets.length > 1) {
      return null;
    }
    const [clientId] = ids;
    if (header !== undefined) {
      const basic = parseBasicClientCredentials(header);
      if (!basic || secrets.length || (clientId !== undefined && clientId !== basic.clientId)) {
        return null;
      }
      const authentication = await this.authenticateSecret(realm, basic, "client_secret_basic");
      return authentication ? { clientId: basic.clientId, authentication } : null;
    }
    return null;
  }

  private async authenticateSecret(
    realm: AuthRealm,
    basic: ApplicationOAuthBasicCredentials,
    method: "client_secret_basic",
  ): Promise<AuthenticatedApplicationOAuthClient | null> {
    const credentials = await this.clients.findCredentials(realm, basic.clientId);
    if (
      !credentials ||
      credentials.public ||
      credentials.tokenEndpointAuthMethod !== method ||
      credentials.clientId !== basic.clientId ||
      credentials.realmId !== realm.id
    ) {
      return null;
    }
    const secretMatch = this.codec.match(basic.clientSecret, credentials);
    return secretMatch ? { credentials, secretMatch } : null;
  }

  /** Confidential first-party client explicitly allowed to use the headless API. */
  async authenticateHeadless(
    realm: AuthRealm,
    authorizationHeader: string | undefined,
  ): Promise<AuthenticatedApplicationOAuthClient | null> {
    const authenticated = await this.authenticateConfidential(realm, authorizationHeader);
    if (!authenticated || !authenticated.credentials.skipConsent) {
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
  const match = /^Basic +([A-Za-z0-9+/]+={0,2})$/iu.exec(header);
  if (!match) {
    return null;
  }
  const encoded = match[1]!;
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.toString("base64").replace(/=+$/u, "") !== encoded.replace(/=+$/u, "")) {
    return null;
  }
  let decoded: string;
  try {
    decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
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
  try {
    return decodeURIComponent(value.replaceAll("+", " "));
  } catch {
    return "";
  }
}
