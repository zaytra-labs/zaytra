import type { UserError } from "../../kernel/BaseScript.js";
import { isBoundedObject, isUnsafeKey } from "../../kernel/userMetadata.js";
import type { FileCreateExternalParams } from "./dto/FileCreateExternalDto.js";

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);
const VIMEO_HOSTS = new Set(["vimeo.com", "www.vimeo.com", "player.vimeo.com"]);

/** The media ID in a URL of the provider, or null when the URL is not a page of its media. */
const MEDIA_ID: Record<string, (url: URL) => string | null | undefined> = {
  YOUTUBE({ hostname, pathname, searchParams }) {
    let id: string | null | undefined;
    if (["youtu.be", "www.youtu.be"].includes(hostname)) {
      id = /^\/([^/]+)\/?$/.exec(pathname)?.[1];
    } else if (YOUTUBE_HOSTS.has(hostname)) {
      id = /^\/watch\/?$/.test(pathname)
        ? searchParams.get("v")
        : /^\/(?:embed|shorts|live|v)\/([^/]+)\/?$/.exec(pathname)?.[1];
    }
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  },
  // An unlisted video has its access hash after the ID.
  VIMEO: ({ hostname, pathname }) =>
    VIMEO_HOSTS.has(hostname) ? /\/(\d+)(?:\/[0-9a-f]+)?\/?$/.exec(pathname)?.[1] : null,
};

function parseHttpUrl(value: string): URL | null {
  // The URL parser silently removes line breaks and tabs.
  // oxlint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(value) || !URL.canParse(value)) {
    return null;
  }
  const url = new URL(value);
  return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url : null;
}

function carriesHtml(value: unknown): boolean {
  if (typeof value === "string") {
    return /<[a-z!/]/i.test(value);
  }
  return !!value && typeof value === "object" && Object.values(value).some(carriesHtml);
}

/** Checks everything about an external file that needs no database. */
export function validateExternalFile(
  params: FileCreateExternalParams,
  owner: { projectId: string; organizationId: string },
): UserError[] {
  const { provider, externalId, url, thumbnailUrl, width, height, durationMs } = params;
  const errors: UserError[] = [];
  const fail = (field: string, code: string, message: string) =>
    errors.push({ field: [field], code, message });

  const parsed = parseHttpUrl(url);
  const mediaId = parsed && MEDIA_ID[provider]?.(parsed);
  if (!parsed) {
    fail("url", "INVALID_URL", "url must be an absolute HTTP(S) URL without credentials");
  } else if (provider in MEDIA_ID && !mediaId) {
    fail("url", "INVALID_URL", "url is not a media page of the provider");
  } else if (mediaId && mediaId !== externalId) {
    fail("externalId", "EXTERNAL_ID_MISMATCH", "externalId differs from the ID in the URL");
  }
  if (thumbnailUrl && !parseHttpUrl(thumbnailUrl)) {
    fail(
      "thumbnailUrl",
      "INVALID_URL",
      "thumbnailUrl must be an absolute HTTP(S) URL without credentials",
    );
  }
  if ((width === undefined) !== (height === undefined)) {
    fail(
      width === undefined ? "width" : "height",
      "INCOMPLETE_DIMENSIONS",
      "width and height must be set together",
    );
  }

  const meta: unknown = params.providerMeta;
  if (meta === undefined) {
    return errors;
  }
  if (!isBoundedObject(meta, isUnsafeKey) || carriesHtml(meta)) {
    fail("providerMeta", "INVALID_PROVIDER_META", "Invalid or unsafe provider metadata");
    return errors;
  }
  const canonical: Record<string, unknown> = {
    provider,
    externalId,
    url,
    thumbnailUrl,
    width,
    height,
    durationMs,
    ...owner,
  };
  for (const [field, value] of Object.entries(canonical)) {
    const given = meta[field];
    if (
      Object.hasOwn(meta, field) &&
      (typeof given === "string" ? given.trim() : given) !== value
    ) {
      errors.push({
        field: ["providerMeta", field],
        code: "CONFLICTING_PROVIDER_METADATA",
        message: `${field} differs from the value of the file`,
      });
    }
  }
  return errors;
}
