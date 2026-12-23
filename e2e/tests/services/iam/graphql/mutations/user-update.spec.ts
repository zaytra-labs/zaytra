import type { APIRequestContext } from "@playwright/test";
import { encodeGlobalIdByType, GlobalIdEntity, parseGlobalId } from "@zaytra/graphql-global-id";
import { randomUUID } from "node:crypto";
import {
  LocaleCode,
  UserAvatarUploadDocument,
  UserProfileCurrentDocument,
  UserProfileUpdateDocument,
  type UserUpdateProfileInput,
} from "../../../../../codegen/graphql.js";
import { query } from "../../../../../fixtures/database.js";
import { graphql } from "../../../../../fixtures/graphql.js";
import { fileId, image, sendUpload } from "../../../../../fixtures/media.js";
import { platformUser } from "../../../../../fixtures/session.js";
import { mediaStorage } from "../../../../../fixtures/storage.js";
import { expect, httpRequest, zaytraTest } from "../../../../../fixtures/testing.js";

interface Endpoints {
  gateway: string;
  iam: string;
  databases: { business: string };
}

/** The own profile of a new platform user, its row and the Media references of its avatars. */
async function profileOwner(request: APIRequestContext, endpoints: Endpoints) {
  const { auth, user } = await platformUser(request, endpoints);
  const { gateway } = endpoints;
  const userId = parseGlobalId(user.id).id;
  const db = (sql: string) => query(endpoints.databases.business, sql, [userId]);

  const update = async (profile: UserUpdateProfileInput) =>
    (await graphql(request, gateway, UserProfileUpdateDocument, { profile }, auth)).userUpdate;
  const apply = async (profile: UserUpdateProfileInput) => {
    const result = await update(profile);
    expect(result.userErrors).toEqual([]);
    expect(result.operationResults).toEqual([
      { type: "PROFILE", applied: true, entityId: user.id, errors: [] },
    ]);
    return result.user!;
  };
  const read = async () =>
    (await graphql(request, gateway, UserProfileCurrentDocument, {}, auth)).currentUser!;
  const stored = async () => (await db("SELECT * FROM iam.platform_user WHERE id=$1"))[0];
  const references = () =>
    db(
      `SELECT file_id, role, attachment_id, created_at FROM media.file_back_refs
       WHERE service='iam' AND entity_type='user' AND entity_id=$1`,
    );
  /** The update fails with this error and changes neither the profile nor Media. */
  const reject = async (profile: UserUpdateProfileInput, code: string | null, field: string) => {
    const before = [await stored(), await references()];
    const { user: changed, userErrors } = await update(profile);
    expect(changed).toBeNull();
    expect(userErrors).toHaveLength(1);
    expect(userErrors[0]!.field?.at(-1)).toBe(field);
    if (code) {
      expect(userErrors[0]!.code).toBe(code);
    }
    expect([await stored(), await references()]).toEqual(before);
  };
  const uploadAvatar = async (color: string) => {
    const { status, body } = await sendUpload(
      request,
      gateway,
      UserAvatarUploadDocument,
      { input: { file: null } },
      "variables.input.file",
      { name: "avatar.png", mimeType: "image/png", buffer: await image(color) },
      auth,
    );
    expect(status, JSON.stringify(body)).toBe(200);
    expect(body.errors).toBeUndefined();
    const { file, userErrors } = body.data!.profileAvatarUpload;
    expect(userErrors).toEqual([]);
    return file!.id;
  };
  const displayName = async () => {
    const response = await httpRequest(
      request,
      endpoints.iam + "/auth/platform/oauth2/userinfo",
      "/auth/platform/oauth2/userinfo",
      { headers: auth },
    );
    expect(response.status()).toBe(200);
    return (await response.json()).name;
  };
  return { apply, read, stored, references, reject, uploadAvatar, displayName };
}

zaytraTest(
  {
    sc: ["SC-up14", "SC-up15", "SC-up16", "SC-up17"],
    surface: "Mutation.userUpdate",
    aspects: ["happy-path", "validation"],
    title: "a user changes single profile fields and the others are kept",
  },
  async ({ request, endpoints }) => {
    const owner = await profileOwner(request, endpoints);
    await owner.apply({ firstName: "Ada", lastName: "Lovelace" });
    expect(await owner.displayName()).toBe("Ada Lovelace");

    const renamed = await owner.apply({ lastName: "Byron" });
    expect(renamed).toMatchObject({ firstName: "Ada", lastName: "Byron", locale: null });
    expect(await owner.displayName()).toBe("Ada Byron");

    const localized = await owner.apply({ locale: LocaleCode.De });
    expect(localized).toMatchObject({
      firstName: "Ada",
      lastName: "Byron",
      avatar: null,
      locale: LocaleCode.De,
    });
    expect(await owner.displayName()).toBe("Ada Byron");

    const before = [await owner.stored(), await owner.read()];
    expect(await owner.apply({})).toEqual(before[1]);
    expect([await owner.stored(), await owner.read()]).toEqual(before);
    expect(await owner.references()).toEqual([]);

    await owner.reject({ firstName: "" }, null, "firstName");
    await owner.reject({ firstName: "a".repeat(101) }, null, "firstName");
    await owner.reject({ firstName: "Grace", avatarId: "not-a-uuid" }, null, "avatarId");
  },
);

zaytraTest(
  {
    sc: ["SC-z0j1", "SC-up19", "SC-up20", "SC-up21", "SC-up23"],
    surfaces: ["Mutation.userUpdate", "Mutation.profileAvatarUpload", "Query.currentUser"],
    aspects: ["happy-path", "tenant-isolation", "validation"],
    title: "only an own active file becomes the avatar, together with the other fields",
  },
  async ({ request, endpoints }) => {
    await mediaStorage();
    const owner = await profileOwner(request, endpoints);
    const stranger = await profileOwner(request, endpoints);
    const avatarId = await owner.uploadAvatar("#ff6600");
    const foreignId = await stranger.uploadAvatar("#0066ff");
    expect(await owner.references()).toEqual([]);

    const changed = await owner.apply({
      firstName: "Ada",
      lastName: "Lovelace",
      locale: LocaleCode.Uk,
      avatarId,
    });
    expect(changed).toMatchObject({
      firstName: "Ada",
      lastName: "Lovelace",
      locale: LocaleCode.Uk,
      avatar: { id: avatarId },
      isProfileComplete: true,
    });
    expect(await owner.read()).toEqual(changed);
    const linked = await owner.references();
    expect(linked).toEqual([
      {
        file_id: fileId(avatarId),
        role: "avatar",
        attachment_id: expect.any(String),
        created_at: expect.any(Date),
      },
    ]);
    expect(await owner.stored()).toMatchObject({
      first_name: "Ada",
      last_name: "Lovelace",
      locale: "uk",
      avatar_file_id: fileId(avatarId),
      avatar_attachment_id: linked[0].attachment_id,
    });

    await owner.reject(
      { firstName: "Grace", avatarId: foreignId },
      "MEDIA_FILE_FORBIDDEN",
      "avatarId",
    );
    await owner.reject(
      { avatarId: encodeGlobalIdByType(randomUUID(), GlobalIdEntity.File) },
      "MEDIA_FILE_NOT_FOUND",
      "avatarId",
    );
    expect(await stranger.references()).toEqual([]);

    const renamed = await owner.apply({ firstName: "Augusta", avatarId });
    expect(renamed).toMatchObject({ firstName: "Augusta", avatar: { id: avatarId } });
    expect(await owner.references()).toEqual(linked);
    expect(await owner.stored()).toMatchObject({
      avatar_attachment_id: linked[0].attachment_id,
    });
  },
);
