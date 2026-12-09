import { print } from "graphql";
import sharp from "sharp";
import { Client } from "minio";
import { test, expect } from "../../../fixtures/api.js";
import { session } from "../../../fixtures/session.js";
import { graphql } from "../../../fixtures/graphql.js";
import { MigrationUploadDocument, MigrationFileDocument } from "../../../codegen/graphql.js";

test("SC-u4p8 Media: JPEG via gateway is stored in S3; foreign tenant cannot see the file", async ({
  request,
  endpoints,
}) => {
  const owner = await session(request, endpoints.gateway);
  const outsider = await session(request, endpoints.gateway);
  const s3 = new Client({
    endPoint: "127.0.0.1",
    port: 19000,
    useSSL: false,
    accessKey: "minioadmin",
    secretKey: "minioadmin",
  });
  if (!(await s3.bucketExists("media"))) {
    await s3.makeBucket("media", "us-east-1");
  }
  const bytes = await sharp({ create: { width: 2, height: 2, channels: 3, background: "#ff6600" } })
    .jpeg()
    .toBuffer();
  const response = await request.post(`${endpoints.gateway}/graphql`, {
    headers: { ...owner.headers, "apollo-require-preflight": "true" },
    multipart: {
      operations: JSON.stringify({
        query: print(MigrationUploadDocument),
        variables: { input: { file: null, altText: "Migration" } },
      }),
      map: JSON.stringify({ "0": ["variables.input.file"] }),
      "0": { name: "migration.jpg", mimeType: "image/jpeg", buffer: bytes },
    },
  });
  expect(response.status(), await response.text()).toBe(200);
  const body = await response.json();
  expect(body.errors).toBeUndefined();
  const result = body.data.mediaMutation.fileUpload;
  expect(result.userErrors).toEqual([]);
  expect(result.file).toMatchObject({
    mimeType: "image/jpeg",
    originalName: "migration.jpg",
    sizeBytes: String(bytes.length),
  });
  const url = new URL(result.file.originUrl);
  const key = decodeURIComponent(url.pathname.replace(/^\/media\//, ""));
  try {
    const object = await s3.getObject("media", key);
    const chunks: Buffer[] = [];
    for await (const chunk of object) {
      chunks.push(Buffer.from(chunk));
    }
    expect(Buffer.concat(chunks)).toEqual(bytes);
    const visible = await graphql(
      request,
      endpoints.gateway,
      MigrationFileDocument,
      { id: result.file.id },
      owner.headers,
    );
    expect(visible.mediaQuery.file).toEqual(result.file);
    const hidden = await graphql(
      request,
      endpoints.gateway,
      MigrationFileDocument,
      { id: result.file.id },
      outsider.headers,
    );
    expect(hidden.mediaQuery.file).toBeNull();
  } finally {
    await s3.removeObject("media", key);
  }
});
