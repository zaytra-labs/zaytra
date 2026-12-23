import { KernelError } from "@zaytra/service-runtime";
import { BlockList, isIP } from "node:net";
import type { IncomingMessage } from "node:http";
export function createClientIpResolver(cidrs: readonly string[]) {
  const trusted = new BlockList();
  for (const cidr of cidrs) {
    const [address, rawBits] = cidr.split("/");
    const family = isIP(address!);
    if (!family || cidr.split("/").length > 2) {
      throw new KernelError("APP_HTTP_PROXY_CIDR_INVALID", "APP_HTTP_PROXY_CIDR_INVALID");
    }
    const maxBits = family === 4 ? 32 : 128;
    const bits = rawBits === undefined ? maxBits : Number(rawBits);
    if (!Number.isInteger(bits) || bits < 0 || bits > maxBits) {
      throw new KernelError("APP_HTTP_PROXY_CIDR_INVALID", "APP_HTTP_PROXY_CIDR_INVALID");
    }
    trusted.addSubnet(address!, bits, family === 4 ? "ipv4" : "ipv6");
  }
  const normalize = (value: string) => {
    const mapped = value.replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i, "$1");
    if (isIP(mapped) === 4) {
      return mapped;
    }
    if (isIP(mapped) === 6) {
      return new URL(`http://[${mapped}]`).hostname.slice(1, -1);
    }
    return null;
  };
  const isTrusted = (value: string) => {
    const address = normalize(value);
    return address !== null && trusted.check(address, isIP(address) === 4 ? "ipv4" : "ipv6");
  };
  return {
    isTrusted,
    resolve: (request: IncomingMessage): string => {
      let address = normalize(request.socket.remoteAddress ?? "") ?? "0.0.0.0";
      const forwarded = request.headers["x-forwarded-for"];
      const chain = (typeof forwarded === "string" ? forwarded.split(",") : []).map((value) =>
        normalize(value.trim()),
      );
      if (chain.some((value) => value === null)) {
        return address;
      }
      for (let i = chain.length - 1; i >= 0 && isTrusted(address); i--) {
        address = chain[i]!;
      }
      return address;
    },
  };
}
