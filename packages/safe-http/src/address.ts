import { isIP } from "node:net";

// IPv4 ranges that must never be reachable from a user-supplied URL: "this" network, private,
// CGNAT, loopback, link-local (including cloud metadata 169.254.169.254), IETF protocol
// assignments, documentation, benchmarking, multicast, reserved and broadcast.
const FORBIDDEN_IPV4: ReadonlyArray<readonly [string, number]> = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];

const FORBIDDEN_IPV4_RANGES = FORBIDDEN_IPV4.map(([base, bits]) => {
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return { network: (ipv4ToNumber(base)! & mask) >>> 0, mask };
});

/** Strips the brackets Node's URL parser keeps around IPv6 literals in `hostname`. */
export function stripBrackets(hostname: string): string {
  const match = /^\[(.+)\]$/.exec(hostname);
  return match ? match[1]! : hostname;
}

/**
 * True when the address belongs to a network a user-supplied URL must not reach. IPv4-mapped,
 * IPv4-compatible, IPv4-translated, NAT64 and 6to4 IPv6 forms are unwrapped, so the same IPv4 address cannot be smuggled
 * through IPv6 notation. Unparseable input is treated as forbidden.
 */
export function isForbiddenAddress(rawAddress: string): boolean {
  const address = stripBrackets(rawAddress.trim()).split("%", 1)[0]!.toLowerCase();
  const family = isIP(address);
  if (family === 4) {
    return isForbiddenIpv4(ipv4ToNumber(address)!);
  }
  if (family === 6) {
    const groups = parseIpv6(address);
    return groups === null ? true : isForbiddenIpv6(groups);
  }
  return true;
}

function isForbiddenIpv4(value: number): boolean {
  return FORBIDDEN_IPV4_RANGES.some(({ network, mask }) => (value & mask) >>> 0 === network);
}

function isForbiddenIpv6(groups: readonly number[]): boolean {
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const embeddedIpv4 = ((g6 << 16) | g7) >>> 0;
  const firstFiveZero = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0;
  // :: and ::1
  if (firstFiveZero && g5 === 0 && g6 === 0 && (g7 === 0 || g7 === 1)) {
    return true;
  }
  // ::ffff:a.b.c.d (mapped) and ::a.b.c.d (deprecated compatible form)
  if (firstFiveZero && (g5 === 0xffff || g5 === 0)) {
    return isForbiddenIpv4(embeddedIpv4);
  }
  // ::ffff:0:a.b.c.d (SIIT IPv4-translated form)
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0xffff && g5 === 0) {
    return isForbiddenIpv4(embeddedIpv4);
  }
  // 64:ff9b::/96 NAT64 well-known prefix embeds an IPv4 address
  if (g0 === 0x64 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    return isForbiddenIpv4(embeddedIpv4);
  }
  // 2002::/16 6to4 embeds an IPv4 address in the second and third groups
  if (g0 === 0x2002) {
    return isForbiddenIpv4(((g1 << 16) | g2) >>> 0);
  }
  return (
    (g0 & 0xfe00) === 0xfc00 || // fc00::/7 unique local
    (g0 & 0xffc0) === 0xfe80 || // fe80::/10 link-local
    (g0 & 0xffc0) === 0xfec0 || // fec0::/10 deprecated site-local
    (g0 & 0xff00) === 0xff00 || // ff00::/8 multicast
    (g0 === 0x2001 && g1 === 0x0db8) || // 2001:db8::/32 documentation
    (g0 & 0xfff0) === 0x3ff0 || // 3fff::/20 documentation
    (g0 === 0x2001 && g1 === 0) || // 2001::/32 Teredo, hides the IPv4 it tunnels to
    (g0 === 0x2001 && g1 === 0x0002 && g2 === 0) || // 2001:2::/48 benchmarking
    (g0 === 0x0064 && g1 === 0xff9b && g2 === 0x0001) || // 64:ff9b:1::/48 local-use NAT64
    (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) // 100::/64 discard
  );
}

function ipv4ToNumber(address: string): number | null {
  const parts = address.split(".");
  if (parts.length !== 4) {
    return null;
  }
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) {
      return null;
    }
    const octet = Number(part);
    if (octet > 255) {
      return null;
    }
    value = value * 256 + octet;
  }
  return value >>> 0;
}

function parseIpv6(address: string): number[] | null {
  let text = address;
  const groups: number[] = [];
  // Trailing dotted IPv4 (::ffff:127.0.0.1) becomes two hex groups.
  const dotted = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text);
  let tail: number[] = [];
  if (dotted) {
    const value = ipv4ToNumber(dotted[1]!);
    if (value === null) {
      return null;
    }
    tail = [(value >>> 16) & 0xffff, value & 0xffff];
    text = text.slice(0, -dotted[1]!.length);
    if (text.endsWith(":") && !text.endsWith("::")) {
      text = text.slice(0, -1);
    }
  }
  const halves = text.split("::");
  if (halves.length > 2) {
    return null;
  }
  const parse = (part: string) =>
    part.length === 0 ? [] : part.split(":").map((group) => Number.parseInt(group, 16));
  const head = parse(halves[0]!);
  const rest = halves.length === 2 ? parse(halves[1]!) : [];
  const explicit = head.length + rest.length + tail.length;
  if (head.concat(rest).some((group) => Number.isNaN(group) || group < 0 || group > 0xffff)) {
    return null;
  }
  if (halves.length === 1) {
    if (explicit !== 8) {
      return null;
    }
    groups.push(...head, ...tail);
  } else {
    if (explicit > 7) {
      return null;
    }
    groups.push(...head, ...Array.from({ length: 8 - explicit }, () => 0), ...rest, ...tail);
  }
  return groups.length === 8 ? groups : null;
}
