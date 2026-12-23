import { expect, test } from "vitest";
import type { FileCreateExternalParams } from "./dto/FileCreateExternalDto.js";
import { validateExternalFile } from "./validateExternalFile.js";

const id = "dQw4w9WgXcQ";
const owner = { projectId: "project", organizationId: "organization" };
const refused = (params: Partial<FileCreateExternalParams>) =>
  validateExternalFile(
    { provider: "URL", externalId: "file", url: "https://assets.test/file", ...params },
    owner,
  ).map(({ code, field }) => `${code} ${field?.join(".")}`);

test("SC-fx2w the addresses of one video are accepted", () => {
  for (const url of [
    `https://www.youtube.com/watch?v=${id}&t=10`,
    `https://M.YouTube.com/watch?list=1&v=${id}`,
    `https://youtu.be/${id}?si=1`,
    `https://youtube.com/shorts/${id}`,
    `https://www.youtube-nocookie.com/embed/${id}`,
  ]) {
    expect(refused({ provider: "YOUTUBE", externalId: id, url }), url).toEqual([]);
  }
  for (const url of [
    "https://vimeo.com/76979871",
    "https://vimeo.com/76979871/8272103f6e",
    "https://vimeo.com/channels/staffpicks/76979871",
    "https://player.vimeo.com/video/76979871?h=8272103f6e",
  ]) {
    expect(refused({ provider: "VIMEO", externalId: "76979871", url }), url).toEqual([]);
  }
  expect(refused({ url: "http://localhost:3000/file" })).toEqual([]);
});

test("SC-fx2w an address of another host or of no video is refused", () => {
  for (const url of [
    `https://youtube.com.test/watch?v=${id}`,
    `https://vimeo.com/${id}`,
    "https://www.youtube.com/@channel",
    `https://user@www.youtube.com/watch?v=${id}`,
    `https://www.youtube.com/watch?v=${id}\n`,
  ]) {
    expect(refused({ provider: "YOUTUBE", externalId: id, url }), url).toEqual(["INVALID_URL url"]);
  }
  expect(refused({ provider: "YOUTUBE", externalId: "x", url: `https://youtu.be/${id}` })).toEqual([
    "EXTERNAL_ID_MISMATCH externalId",
  ]);
});

test("SC-fx2z one dimension names the missing one", () => {
  expect(refused({ width: 10 })).toEqual(["INCOMPLETE_DIMENSIONS height"]);
  expect(refused({ height: 10 })).toEqual(["INCOMPLETE_DIMENSIONS width"]);
});

test("SC-fx7j SC-fx7k metadata is bounded and agrees with the file", () => {
  const meta = (providerMeta: unknown) =>
    refused({ providerMeta: providerMeta as Record<string, unknown> });
  expect(meta({ category: { id: 27 }, provider: "URL", externalId: " file " })).toEqual([]);
  for (const invalid of [
    [],
    "text",
    { nested: { access_token: "x" } },
    { cookies: "x" },
    { html: "<b>bold</b>" },
    { size: "x".repeat(65536) },
    JSON.parse('{"__proto__":{}}'),
  ]) {
    expect(meta(invalid)).toEqual(["INVALID_PROVIDER_META providerMeta"]);
  }
  expect(meta({ projectId: "another", width: 10 })).toEqual([
    "CONFLICTING_PROVIDER_METADATA providerMeta.width",
    "CONFLICTING_PROVIDER_METADATA providerMeta.projectId",
  ]);
});
