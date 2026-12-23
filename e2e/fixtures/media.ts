import { once } from "node:events";
import { rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type APIRequestContext, type TestInfo } from "@playwright/test";
import type { TypedDocumentNode } from "@graphql-typed-document-node/core";
import { decodeGlobalIdByType, GlobalIdEntity, parseGlobalId } from "@zaytra/graphql-global-id";
import { print } from "graphql";
import sharp from "sharp";
import {
  FileProvider,
  FileUploadFromUrlJobStatus,
  LibraryFileCreateDocument,
  LibraryFileDeleteDocument,
  LibraryFileReadDocument,
  LibraryFilesDocument,
  LibraryFileUpdateDocument,
  UploadFromUrlDocument,
  UploadFromUrlJobDocument,
  type FileCreateExternalInput,
  type FileFieldsUpdateInput,
  type FileUpdateInput,
  type LibraryFilesQueryVariables,
} from "../codegen/graphql.js";
import { expect } from "./api.js";
import { query } from "./database.js";
import { graphql } from "./graphql.js";
import { session } from "./session.js";
import { storageReady } from "./storage.js";
import { recordGraphqlExecution } from "./testing.js";

interface Endpoints {
  gateway: string;
  iam: string;
  databases: { business: string };
}

export const fileId = (id: string) => decodeGlobalIdByType(id, GlobalIdEntity.File);

const WINDOW = 5000;
/** Window 0 of a test holds its first command. A time shared by the file would fall behind. */
const starts = new WeakMap<TestInfo, number>();

/**
 * Send a command in the chosen idempotency window of 5 seconds. Media compares only commands of one
 * window, so a repeat in window 0 is a retry and a repeat in window 1 is a new command.
 */
export async function inWindow<T>(window: number, command: () => Promise<T>): Promise<T> {
  const clock = process.env.E2E_ADMISSION_CLOCK!;
  const started = starts.get(test.info()) ?? Date.now();
  starts.set(test.info(), started);
  const instant = (Math.floor(started / WINDOW) + window) * WINDOW;
  writeFileSync(clock, String(instant), { mode: 0o600 });
  try {
    return await command();
  } finally {
    rmSync(clock, { force: true });
  }
}

export function image(background: string, size = 4) {
  return sharp({ create: { width: size, height: size, channels: 3, background } })
    .png()
    .toBuffer();
}

/** Serve a PNG at every path and count the downloads. Media accepts `localhost` in development. */
export async function imageServer(background: string) {
  const buffer = await image(background);
  const downloads: string[] = [];
  const server = createServer((incoming, response) => {
    downloads.push(incoming.url!);
    response.writeHead(200, { "content-type": "image/png" }).end(buffer);
  });
  server.listen(0);
  await once(server, "listening");
  return {
    buffer,
    downloads,
    origin: `http://localhost:${(server.address() as AddressInfo).port}`,
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}

/** Send a multipart mutation whose only binary is at `path`, a path like `variables.input.file`. */
export async function sendUpload<Result, Variables>(
  request: APIRequestContext,
  gateway: string,
  document: TypedDocumentNode<Result, Variables>,
  variables: Variables,
  path: string,
  file: { name: string; mimeType: string; buffer: Buffer },
  headers: Record<string, string>,
) {
  const response = await request.post(`${gateway}/graphql`, {
    failOnStatusCode: false,
    headers: { ...headers, "apollo-require-preflight": "true" },
    multipart: {
      operations: JSON.stringify({ query: print(document), variables }),
      map: JSON.stringify({ "0": [path] }),
      "0": file,
    },
  });
  const status = response.status();
  const body = (await response.json()) as {
    data?: Result | null;
    errors?: readonly { message: string; extensions?: { code?: string } }[];
  };
  recordGraphqlExecution({ document, httpStatus: status, body });
  return { status, body };
}

export const objectKey = (originUrl: string) =>
  decodeURIComponent(new URL(originUrl).pathname.replace(/^\/media\//, ""));

/** The media library of one project, its rows and the events about its files. */
export async function mediaLibrary(
  request: APIRequestContext,
  endpoints: Endpoints,
  tenant?: Awaited<ReturnType<typeof session>>,
) {
  const owner = tenant ?? (await session(request, endpoints));
  const { gateway } = endpoints;
  const { headers } = owner;
  const db = (sql: string, params: unknown[] = []) =>
    query(endpoints.databases.business, sql, params);
  const projectId = decodeGlobalIdByType(owner.project.id, GlobalIdEntity.Project);
  const organizationId = decodeGlobalIdByType(owner.organizationId, GlobalIdEntity.Organization);
  const ready = () => storageReady(endpoints.databases.business, organizationId);
  let names = 0;

  const register = async (input: Partial<FileCreateExternalInput> = {}) => {
    const externalId = `${owner.suffix}-${++names}`;
    const external = {
      provider: FileProvider.Url,
      externalId,
      url: `https://assets.invalid/${externalId}`,
      ...input,
    };
    return (
      await graphql(request, gateway, LibraryFileCreateDocument, { input: { external } }, headers)
    ).fileCreate;
  };
  const update = async (id: string, operations: FileUpdateInput) =>
    (
      await graphql(
        request,
        gateway,
        LibraryFileUpdateDocument,
        { fileId: id, operations },
        headers,
      )
    ).fileUpdate;
  const remove = async (id: string, permanent?: boolean) =>
    (await graphql(request, gateway, LibraryFileDeleteDocument, { fileId: id, permanent }, headers))
      .fileDelete;

  /** Create an external file. `fields` sets what the creation itself does not accept. */
  const external = async (
    input: Partial<FileCreateExternalInput> = {},
    fields?: FileFieldsUpdateInput,
  ) => {
    const created = await register(input);
    expect(created.userErrors).toEqual([]);
    const { id } = created.file!;
    if (fields) {
      expect((await update(id, { fields })).userErrors).toEqual([]);
    }
    return id;
  };
  const trash = async (id: string) => {
    expect(await remove(id)).toMatchObject({ deletedFileId: id, userErrors: [] });
  };
  /** Upload a PNG. The bucket must exist, see `mediaStorage`. */
  const upload = async (background: string, name = "image.png") => {
    await ready();
    const buffer = await image(background);
    const { status, body } = await sendUpload(
      request,
      gateway,
      LibraryFileCreateDocument,
      { input: { upload: { file: null } } },
      "variables.input.upload.file",
      { name, mimeType: "image/png", buffer },
      headers,
    );
    expect(status, JSON.stringify(body)).toBe(200);
    expect(body.errors).toBeUndefined();
    const { file, userErrors } = body.data!.fileCreate;
    expect(userErrors).toEqual([]);
    return { id: file!.id, file: file!, key: objectKey(file!.originUrl!), buffer };
  };

  const importUrls = async (requestKey: string, urls: string[]) =>
    (
      await graphql(
        request,
        gateway,
        UploadFromUrlDocument,
        { input: { requestKey, urls } },
        headers,
      )
    ).fileUploadFromUrl;
  const job = async (id: string) =>
    (await graphql(request, gateway, UploadFromUrlJobDocument, { id }, headers))
      .fileUploadFromUrlJob;
  /** Import images and wait until every item has a result. */
  const imported = async (requestKey: string, urls: string[]) => {
    await ready();
    const accepted = await importUrls(requestKey, urls);
    expect(accepted.userErrors).toEqual([]);
    const { id } = accepted.job!;
    await expect
      .poll(async () => (await job(id))?.status, { timeout: 60000 })
      .toBe(FileUploadFromUrlJobStatus.Completed);
    return (await job(id))!;
  };

  const read = async (id: string) =>
    (await graphql(request, gateway, LibraryFileReadDocument, { id }, headers)).file;
  const list = async (variables: LibraryFilesQueryVariables = {}) => {
    const { files } = await graphql(request, gateway, LibraryFilesDocument, variables, headers);
    const { totalCount, pageInfo, edges } = files;
    return { totalCount, pageInfo, nodes: edges.map(({ node }) => node) };
  };

  /** Everything Media stores about a file, for a comparison before and after a command. */
  const rows = async (id: string) => {
    const [row] = await db(
      `SELECT
        (SELECT to_jsonb(f) FROM media.files f WHERE f.id=$1) AS file,
        (SELECT to_jsonb(s) FROM media.file_deletion_states s WHERE s.file_id=$1) AS state,
        (SELECT to_jsonb(e) FROM media.external_media e WHERE e.file_id=$1) AS external,
        (SELECT to_jsonb(o) FROM media.s3_objects o WHERE o.file_id=$1) AS object,
        (SELECT coalesce(jsonb_agg(m ORDER BY m.source_file_id),'[]') FROM media.media_sources m
          WHERE m.media_file_id=$1) AS sources,
        (SELECT count(*)::int FROM media.file_back_refs r WHERE r.file_id=$1) AS refs`,
      [fileId(id)],
    );
    return row;
  };
  /** Public events about a file, or their private audit facts. */
  const events = (id: string, eventType: string) =>
    db(
      `SELECT event_id,scope_id,user_id,emit_key,payload,subject_type,subject_id,actor_type,actor_id
       FROM public.domain_events WHERE subject_id=$1 AND event_type=$2 ORDER BY event_sequence`,
      [fileId(id), eventType],
    );
  const audits = (id: string, eventType: string) =>
    db(
      `SELECT payload->'audit' AS audit FROM public.domain_events
       WHERE subject_id=$1 AND event_type='auditFactRecorded' AND payload->>'eventType'=$2
       ORDER BY event_sequence`,
      [fileId(id), eventType],
    ).then((facts) => facts.map(({ audit }) => audit));
  /** Give a file in the trash to a permanent deletion that is still running. */
  const startDeleting = (id: string) =>
    db(
      `UPDATE media.file_deletion_states SET deletion_state='DELETING',attempt_id=gen_random_uuid(),
        workflow_id='e2e-running',deleting_started_at=now() WHERE file_id=$1`,
      [fileId(id)],
    );
  /** Register a use of a file by an entity of another service. */
  const use = (id: string, entityType: string, entityId: string) =>
    db(
      `INSERT INTO media.file_back_refs(file_id,service,entity_type,entity_id,role)
       VALUES($1,'catalog',$2,$3,'image')`,
      [fileId(id), entityType, entityId],
    );

  /** Configure public delivery of this library: profiles, and rules that select one of them. */
  const cdn = async (
    profiles: { name: string; enabled?: boolean; isDefault?: boolean; transform?: object }[],
    rules: { profile: string; priority: number; conditions?: object; overrides?: object }[] = [],
  ) => {
    const [group] = await db(
      "SELECT id FROM media.asset_groups WHERE owner_type='project' AND owner_id=$1",
      [projectId],
    );
    const ids = new Map<string, string>();
    for (const { name, enabled = true, isDefault = false, transform = {} } of profiles) {
      const [row] = await db(
        `INSERT INTO media.cdn_configurations
          (id,asset_group_id,name,provider,base_url,enabled,is_default,transform_config)
         VALUES(gen_random_uuid(),$1,$2,'custom',$3,$4,$5,$6) RETURNING id`,
        [group.id, name, `https://${name}.invalid`, enabled, isDefault, transform],
      );
      ids.set(name, row.id);
    }
    for (const [index, rule] of rules.entries()) {
      const { profile, priority, conditions = {}, overrides = {} } = rule;
      await db(
        `INSERT INTO media.cdn_routing_rules
          (id,asset_group_id,cdn_configuration_id,name,priority,conditions,transform_overrides)
         VALUES(gen_random_uuid(),$1,$2,$3,$4,$5,$6)`,
        [group.id, ids.get(profile), `rule-${index}`, priority, conditions, overrides],
      );
    }
  };

  return {
    owner,
    projectId,
    organizationId,
    userId: parseGlobalId(owner.user.id).id,
    db,
    ready,
    register,
    external,
    upload,
    importUrls,
    imported,
    job,
    update,
    remove,
    trash,
    read,
    list,
    rows,
    events,
    audits,
    startDeleting,
    use,
    cdn,
  };
}
