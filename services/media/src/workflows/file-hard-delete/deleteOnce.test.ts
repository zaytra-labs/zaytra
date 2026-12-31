import { afterEach, expect, it } from "vitest";
import { createServer, type Server, type ServerResponse } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { Client } from "minio";
import { deleteOnce } from "../../infrastructure/s3/deleteOnce.js";

const object = { bucket: "disposal", key: "private/a + b.txt" };
let server: Server | undefined;
afterEach(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = undefined;
  }
});

function storage(port: number) {
  return new Client({
    endPoint: "127.0.0.1",
    port,
    useSSL: false,
    accessKey: "minioadmin",
    secretKey: "minioadmin",
    region: "us-east-1",
    pathStyle: true,
  });
}
async function endpoint(reply: (response: ServerResponse) => void) {
  const calls: string[] = [];
  server = createServer((request, response) => {
    const address = new URL(request.url!, "http://localhost");
    calls.push(
      [
        request.method,
        decodeURIComponent(address.pathname),
        address.searchParams.has("X-Amz-Signature"),
      ].join(" "),
    );
    reply(response);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") {
    throw Error("No test endpoint");
  }
  const client = storage(address.port);
  return { calls, run: (ms = 1000) => deleteOnce(client, object, performance.now() + ms) };
}

it.each([
  [503, "SlowDown", "SlowDown"],
  [503, "", "AmbiguousServiceUnavailable"],
  [307, "", "UnknownOutcome"],
  [403, "AccessDenied", "AccessDenied"],
  [404, "NoSuchBucket", "NoSuchBucket"],
  [404, "", "UnknownOutcome"],
] as const)(
  "SC-md14 sends exactly one signed DELETE for HTTP %i %s",
  async (status, code, expected) => {
    const { calls, run } = await endpoint((response) => {
      response.writeHead(status, { Location: "/do-not-follow" });
      response.end(
        code ? `<Error><Code>${code}</Code><Message>private body</Message></Error>` : "",
      );
    });
    await expect(run()).rejects.toMatchObject({
      code: expected,
      message: "MEDIA_STORAGE_DELETE_FAILED",
    });
    expect(calls).toEqual(["DELETE /disposal/private/a + b.txt true"]);
  },
);

it.each(["NoSuchKey", "NoSuchObject", "NotFound"])(
  "SC-hd5w accepts only confirmed absence (%s)",
  async (code) => {
    const { calls, run } = await endpoint((response) => {
      response.writeHead(404);
      response.end(`<Error><Code>${code}</Code></Error>`);
    });
    await expect(run()).resolves.toBeUndefined();
    expect(calls).toHaveLength(1);
  },
);

it("SC-md14 enforces an absolute deadline through signing, headers, body and late success", async () => {
  let respond: ServerResponse | undefined;
  const { calls, run } = await endpoint((response) => {
    respond = response;
    response.writeHead(200);
    response.flushHeaders();
  });
  await expect(run(-1)).rejects.toMatchObject({ code: "DeadlineExceeded" });
  expect(calls).toHaveLength(0);
  await expect(run(150)).rejects.toMatchObject({ code: "DeadlineExceeded" });
  expect(calls).toHaveLength(1);
  respond?.end();
  await expect(
    deleteOnce(
      { presignedUrl: () => new Promise<string>(() => {}) },
      object,
      performance.now() + 40,
    ),
  ).rejects.toMatchObject({ code: "DeadlineExceeded" });
});

const port = process.env.MEDIA_DELETE_TEST_PORT;
(port ? it : it.skip)(
  "SC-md14 removes only the signed address from real object storage",
  async () => {
    const client = storage(Number(port));
    const bucket = "delete-" + randomUUID();
    await client.makeBucket(bucket);
    try {
      await client.putObject(bucket, object.key, Buffer.from("one"));
      await client.putObject(bucket, "neighbor", Buffer.from("two"));
      await deleteOnce(client, { ...object, bucket }, performance.now() + 10_000);
      await deleteOnce(client, { ...object, bucket }, performance.now() + 10_000);
      await expect(client.statObject(bucket, object.key)).rejects.toMatchObject({
        code: "NotFound",
      });
      expect((await client.statObject(bucket, "neighbor")).size).toBe(3);
    } finally {
      await client.removeObject(bucket, object.key);
      await client.removeObject(bucket, "neighbor");
      await client.removeBucket(bucket);
    }
  },
  30000,
);
