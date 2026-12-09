import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import {
  isForbiddenAddress,
  parseSafeUrl,
  resolveSafeTarget,
  safeRequest,
  SafeHttpError,
  type HostResolver,
} from "./index.js";

describe("isForbiddenAddress", () => {
  it("rejects private, loopback, link-local and metadata IPv4", () => {
    for (const ip of [
      "10.0.0.5",
      "127.0.0.1",
      "172.16.3.4",
      "172.31.255.255",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "255.255.255.255",
    ]) {
      assert.equal(isForbiddenAddress(ip), true, ip);
    }
  });

  it("allows public addresses", () => {
    for (const ip of ["8.8.8.8", "172.32.0.1", "2606:4700::1111", "1.1.1.1"]) {
      assert.equal(isForbiddenAddress(ip), false, ip);
    }
  });

  it("unwraps IPv4-mapped, compatible and NAT64 IPv6", () => {
    for (const ip of [
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "[::ffff:10.0.0.5]",
      "::ffff:a9fe:a9fe",
      "::127.0.0.1",
      "64:ff9b::a00:5",
      "::ffff:0:7f00:1",
      "2002:7f00:1::",
      "2002:a9fe:a9fe::1",
    ]) {
      assert.equal(isForbiddenAddress(ip), true, ip);
    }
    assert.equal(isForbiddenAddress("::ffff:8.8.8.8"), false);
    assert.equal(isForbiddenAddress("2002:808:808::1"), false);
  });

  it("rejects IPv6 ranges that hide or never reach a public host", () => {
    for (const ip of [
      "2001::1",
      "2001:0:4136:e378::1",
      "2001:2::1",
      "3fff::1",
      "64:ff9b:1::a00:5",
    ]) {
      assert.equal(isForbiddenAddress(ip), true, ip);
    }
  });

  it("rejects IPv6 loopback, unique local, link-local and multicast", () => {
    for (const ip of ["::1", "::", "fd00:ec2::254", "fc00::1", "fe80::1", "febf::1", "ff02::1"]) {
      assert.equal(isForbiddenAddress(ip), true, ip);
    }
  });

  it("treats garbage as forbidden", () => {
    assert.equal(isForbiddenAddress("not-an-ip"), true);
  });
});

describe("parseSafeUrl", () => {
  it("accepts HTTPS on the default port only", () => {
    assert.equal(parseSafeUrl("https://example.com/hook").hostname, "example.com");
    assert.throws(() => parseSafeUrl("http://example.com/hook"), { code: "URL_INVALID" });
    assert.throws(() => parseSafeUrl("https://example.com:8443/hook"), { code: "URL_INVALID" });
    assert.throws(() => parseSafeUrl("https://user:pass@example.com/"), { code: "URL_INVALID" });
    assert.throws(() => parseSafeUrl("not a url"), { code: "URL_INVALID" });
  });

  it("rejects internal host names and literals", () => {
    for (const url of [
      "https://localhost/",
      "https://shop.localhost/",
      "https://127.0.0.1/",
      "https://[::1]/",
      "https://[::ffff:7f00:1]/",
      "https://metadata.google.internal/",
      "https://localhost./",
      "https://shop.localhost./",
      "https://metadata.google.internal./",
    ]) {
      assert.throws(() => parseSafeUrl(url), { code: "FORBIDDEN_NETWORK" }, url);
    }
  });

  it("allows everything local when private networks are enabled", () => {
    assert.equal(
      parseSafeUrl("http://127.0.0.1:9999/", { allowPrivateNetworks: true }).port,
      "9999",
    );
  });
});

describe("resolveSafeTarget", () => {
  const resolverFor =
    (...addresses: string[]): HostResolver =>
    async () =>
      addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));

  it("pins the resolved public address", async () => {
    const target = await resolveSafeTarget(
      "https://hooks.example.com/x",
      {},
      resolverFor("93.184.216.34"),
    );
    assert.equal(target.pinnedIp, "93.184.216.34");
    assert.equal(target.pinnedFamily, 4);
  });

  it("rejects a host whose DNS answer moved to a private network after save", async () => {
    await assert.rejects(
      resolveSafeTarget("https://hooks.example.com/x", {}, resolverFor("10.0.0.5")),
      (error: unknown) => error instanceof SafeHttpError && error.code === "FORBIDDEN_NETWORK",
    );
    await assert.rejects(
      resolveSafeTarget("https://hooks.example.com/x", {}, resolverFor("::ffff:10.0.0.5")),
      { code: "FORBIDDEN_NETWORK" },
    );
  });

  it("pins the public record when the answer mixes public and private addresses", async () => {
    const target = await resolveSafeTarget(
      "https://hooks.example.com/x",
      {},
      resolverFor("127.0.0.1", "93.184.216.34"),
    );
    assert.equal(target.pinnedIp, "93.184.216.34");
  });

  it("reports DNS failures", async () => {
    await assert.rejects(
      resolveSafeTarget("https://missing.example.com/", {}, async () => {
        throw Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" });
      }),
      { code: "DNS" },
    );
  });
});

describe("safeRequest", () => {
  let server: Server;
  let port = 0;

  before(async () => {
    server = createServer((request, response) => {
      if (request.url === "/redirect") {
        response.writeHead(302, { location: "http://127.0.0.1:1/elsewhere" });
        response.end();
        return;
      }
      if (request.url === "/large") {
        response.writeHead(200);
        response.end("x".repeat(10_000));
        return;
      }
      if (request.url === "/slow") {
        setTimeout(() => response.end("late"), 500);
        return;
      }
      let body = "";
      request.on("data", (chunk) => (body += chunk));
      request.on("end", () => {
        response.writeHead(200, { "content-type": "text/plain" });
        response.end(`${request.headers.host}|${request.headers.cookie ?? ""}|${body}`);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("connects to the pinned address even when the host name resolves elsewhere", async () => {
    const target = await resolveSafeTarget(
      `http://hooks.example.com:${port}/echo`,
      { allowPrivateNetworks: true },
      async () => [{ address: "127.0.0.1", family: 4 }],
    );
    const response = await safeRequest(target, { method: "POST", body: "payload" });
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.toString(), `hooks.example.com:${port}||payload`);
  });

  it("returns redirects without following them", async () => {
    const target = await resolveSafeTarget(`http://127.0.0.1:${port}/redirect`, {
      allowPrivateNetworks: true,
    });
    const response = await safeRequest(target);
    assert.equal(response.statusCode, 302);
  });

  it("keeps only the first bytes of a large response", async () => {
    const target = await resolveSafeTarget(`http://127.0.0.1:${port}/large`, {
      allowPrivateNetworks: true,
    });
    const response = await safeRequest(target, { maxResponseBytes: 100 });
    assert.equal(response.body.length, 100);
    assert.equal(response.truncated, true);
  });

  it("times out slow responses", async () => {
    const target = await resolveSafeTarget(`http://127.0.0.1:${port}/slow`, {
      allowPrivateNetworks: true,
    });
    await assert.rejects(safeRequest(target, { timeoutMs: 100 }), { code: "TIMEOUT" });
  });

  it("classifies refused connections", async () => {
    const target = await resolveSafeTarget("http://127.0.0.1:1/", { allowPrivateNetworks: true });
    await assert.rejects(safeRequest(target), { code: "CONNECT" });
  });
});
