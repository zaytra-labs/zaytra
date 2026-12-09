import { describe, expect, it } from "@jest/globals";
import type { IncomingMessage } from "node:http";
import { createClientIpResolver } from "./clientIp.js";
const request = (remoteAddress: string, forwarded: string) =>
  ({
    socket: { remoteAddress },
    headers: { "x-forwarded-for": forwarded },
  }) as unknown as IncomingMessage;
describe("Trusted proxies of the public Apps ingress", () => {
  it("ignores spoofed forwarded headers from an untrusted peer", () => {
    expect(createClientIpResolver(["10.0.0.0/8"]).resolve(request("203.0.113.5", "1.2.3.4"))).toBe(
      "203.0.113.5",
    );
  });
  it("walks from the right to the first untrusted hop", () => {
    expect(
      createClientIpResolver(["10.0.0.0/8"]).resolve(
        request("10.0.0.2", "1.2.3.4, 203.0.113.9, 10.0.0.1"),
      ),
    ).toBe("203.0.113.9");
  });
  it("normalizes mapped IPv4 and rejects a corrupted chain", () => {
    const resolver = createClientIpResolver(["10.0.0.0/8"]);
    expect(resolver.resolve(request("::ffff:10.0.0.2", "203.0.113.9"))).toBe("203.0.113.9");
    expect(resolver.resolve(request("10.0.0.2", "bad, 203.0.113.9"))).toBe("10.0.0.2");
  });
});
