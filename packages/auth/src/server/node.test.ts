import { createServer, request as send, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { toNodeHandler } from "./node.js";

let server: Server | undefined;

afterEach(() => {
  server?.close();
  server = undefined;
});

/** Serve the adapter and send one raw request target to it. */
async function call(target: string, seen: string[], method = "GET", body?: string) {
  server = createServer(
    toNodeHandler(
      async (request) => {
        seen.push(request.method + " " + request.url + " " + (await request.text()));
        return new Response("{}", {
          status: 201,
          headers: [
            ["content-type", "application/json"],
            ["set-cookie", "a=1; Path=/"],
            ["set-cookie", "b=2; Path=/"],
          ],
        });
      },
      { origin: "https://app.example.test/ignored" },
    ),
  );
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return new Promise<{ status: number; cookies: string[] }>((resolve, reject) => {
    const outgoing = send({ host: "127.0.0.1", port, method, path: target }, (response) => {
      response.resume();
      response.on("end", () =>
        resolve({ status: response.statusCode!, cookies: response.headers["set-cookie"] ?? [] }),
      );
    });
    outgoing.on("error", reject);
    outgoing.end(body);
  });
}

describe("toNodeHandler", () => {
  it("passes the request on the public origin and returns every cookie", async () => {
    const seen: string[] = [];
    const result = await call("/api/auth/step?x=1", seen, "POST", '{"a":1}');
    expect(seen).toEqual(['POST https://app.example.test/api/auth/step?x=1 {"a":1}']);
    expect(result).toEqual({ status: 201, cookies: ["a=1; Path=/", "b=2; Path=/"] });
  });

  it("rejects absolute-form and protocol-relative request targets", async () => {
    const seen: string[] = [];
    for (const target of ["http://internal.example/api/auth/refresh", "//evil.test/api/auth"]) {
      expect((await call(target, seen)).status).toBe(400);
      server?.close();
    }
    expect(seen).toEqual([]);
  });
});
