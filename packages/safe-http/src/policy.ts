import dns from "node:dns/promises";
import { isIP } from "node:net";
import { isForbiddenAddress, stripBrackets } from "./address.js";
import { SafeHttpError } from "./errors.js";

const BLOCKED_HOSTNAMES = new Set(["localhost", "metadata.google.internal", "metadata"]);

export interface SafeUrlPolicy {
  /** Allowed URL schemes. Defaults to HTTPS only. */
  readonly protocols?: readonly ("http:" | "https:")[];
  /** Allowed explicit ports; `"any"` disables the check. Defaults to the scheme's default port. */
  readonly ports?: readonly number[] | "any";
  /**
   * Development and e2e escape hatch: private, loopback and link-local destinations become
   * reachable. Never enable it where the service handles real tenants.
   */
  readonly allowPrivateNetworks?: boolean;
  /** Host names that may resolve to private addresses (lowercase). */
  readonly allowedPrivateHosts?: ReadonlySet<string>;
}

export interface ResolvedAddress {
  readonly address: string;
  readonly family: 4 | 6;
}

export type HostResolver = (hostname: string) => Promise<readonly ResolvedAddress[]>;

/** A URL plus the single address every connection to it must use. */
export interface SafeTarget {
  readonly url: URL;
  /** The exact IP the connection is pinned to — never re-resolved. */
  readonly pinnedIp: string;
  readonly pinnedFamily: 4 | 6;
}

const systemResolver: HostResolver = async (hostname) => {
  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  return records.map((record) => ({
    address: record.address,
    family: record.family === 6 ? 6 : 4,
  }));
};

/**
 * Syntactic checks that need no network: scheme, credentials, port and well-known internal host
 * names. Use it to reject a URL on save; `resolveSafeTarget` repeats it before every request.
 */
export function parseSafeUrl(rawUrl: string, policy: SafeUrlPolicy = {}): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new SafeHttpError("URL_INVALID", "URL is not valid");
  }
  const protocols = policy.allowPrivateNetworks
    ? ["http:", "https:"]
    : (policy.protocols ?? ["https:"]);
  if (!protocols.includes(url.protocol as "http:" | "https:")) {
    throw new SafeHttpError("URL_INVALID", `URL scheme ${url.protocol} is not allowed`);
  }
  if (url.username || url.password) {
    throw new SafeHttpError("URL_INVALID", "URL must not contain credentials");
  }
  if (!policy.allowPrivateNetworks && url.port !== "" && policy.ports !== "any") {
    const port = Number(url.port);
    if (!(policy.ports ?? []).includes(port)) {
      throw new SafeHttpError("URL_INVALID", `URL port ${port} is not allowed`);
    }
  }
  const hostname = normalizeHostname(url.hostname);
  if (!hostname) {
    throw new SafeHttpError("URL_INVALID", "URL host is missing");
  }
  if (privateAllowed(hostname, policy)) {
    return url;
  }
  if (BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith(".localhost")) {
    throw new SafeHttpError("FORBIDDEN_NETWORK", "URL host points to an internal network");
  }
  if (isIP(hostname) && isForbiddenAddress(hostname)) {
    throw new SafeHttpError("FORBIDDEN_NETWORK", "URL host points to an internal network");
  }
  return url;
}

/**
 * Validates the URL, resolves its host once and returns the address to pin the connection to.
 * A host that resolves only to forbidden networks is rejected; DNS answers that change after this
 * call cannot redirect the request because the connection never resolves the name again.
 */
export async function resolveSafeTarget(
  rawUrl: string,
  policy: SafeUrlPolicy = {},
  resolver: HostResolver = systemResolver,
): Promise<SafeTarget> {
  const url = parseSafeUrl(rawUrl, policy);
  const host = stripBrackets(url.hostname.toLowerCase());
  const allowPrivate = privateAllowed(normalizeHostname(url.hostname), policy);
  const literal = isIP(host);
  if (literal) {
    return { url, pinnedIp: host, pinnedFamily: literal === 6 ? 6 : 4 };
  }
  let records: readonly ResolvedAddress[];
  try {
    records = await resolver(host);
  } catch (error) {
    throw new SafeHttpError("DNS", `Host ${host} could not be resolved`, { cause: error });
  }
  if (records.length === 0) {
    throw new SafeHttpError("DNS", `Host ${host} has no addresses`);
  }
  const safe = records.find((record) => allowPrivate || !isForbiddenAddress(record.address));
  if (!safe) {
    throw new SafeHttpError("FORBIDDEN_NETWORK", "URL host resolves to an internal network");
  }
  return { url, pinnedIp: safe.address, pinnedFamily: safe.family };
}

/**
 * Lowercase host without IPv6 brackets and without the trailing dot of a fully qualified name, so
 * `localhost.` and `metadata.google.internal.` match the blocked and allowed names.
 */
function normalizeHostname(hostname: string): string {
  return stripBrackets(hostname.toLowerCase()).replace(/\.$/u, "");
}

function privateAllowed(hostname: string, policy: SafeUrlPolicy): boolean {
  return policy.allowPrivateNetworks === true || policy.allowedPrivateHosts?.has(hostname) === true;
}
