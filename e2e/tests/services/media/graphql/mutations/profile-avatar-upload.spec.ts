import { parseGlobalId } from "@zaytra/graphql-global-id";
import { ProfileAvatarUploadDocument } from "../../../../../codegen/graphql.js";
import { query } from "../../../../../fixtures/database.js";
import { fileId, image, objectKey, sendUpload } from "../../../../../fixtures/media.js";
import { platformUser } from "../../../../../fixtures/session.js";
import { mediaStorage } from "../../../../../fixtures/storage.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";

const surface = "Mutation.profileAvatarUpload";

zaytraTest(
  {
    sc: ["SC-v1pb", "SC-v1pc"],
    surface,
    aspects: ["happy-path", "auth-unauthenticated"],
    title: "an avatar belongs to the signed-in user, and nobody else can upload one",
  },
  async ({ request, endpoints }) => {
    const user = await platformUser(request, endpoints);
    const s3 = await mediaStorage();
    const buffer = await image("#abcdef");
    const upload = (headers: Record<string, string>) =>
      sendUpload(
        request,
        endpoints.gateway,
        ProfileAvatarUploadDocument,
        { input: { file: null } },
        "variables.input.file",
        { name: "avatar.png", mimeType: "image/png", buffer },
        headers,
      );
    const state = async () => ({
      groups: await query(
        endpoints.databases.business,
        "SELECT id FROM media.asset_groups WHERE owner_type='user_profile' ORDER BY id",
      ),
      files: await query(endpoints.databases.business, "SELECT id FROM media.files ORDER BY id"),
      objects: (await s3.listObjectsV2("media", "", true).toArray()).length,
    });

    const before = await state();
    const { status, body } = await upload({});
    expect(status).toBe(200);
    expect(body).toEqual({
      data: {
        profileAvatarUpload: {
          file: null,
          userErrors: [{ code: "UNAUTHENTICATED", field: null }],
        },
      },
    });
    expect(await state()).toEqual(before);

    // The account has neither an organization nor a project.
    const accepted = await upload(user.auth);
    expect(accepted.body.errors).toBeUndefined();
    const { file, userErrors } = accepted.body.data!.profileAvatarUpload;
    expect(userErrors).toEqual([]);
    expect(file).toMatchObject({ mimeType: "image/png" });
    const key = objectKey(file!.originUrl!);
    try {
      expect(
        await query(
          endpoints.databases.business,
          `SELECT g.owner_type,g.owner_id,g.organization_id,f.provider,s.deletion_state
           FROM media.files f JOIN media.asset_groups g ON g.id=f.asset_group_id
           JOIN media.file_deletion_states s ON s.file_id=f.id WHERE f.id=$1`,
          [fileId(file!.id)],
        ),
      ).toEqual([
        {
          owner_type: "user_profile",
          owner_id: parseGlobalId(user.user.id).id,
          organization_id: null,
          provider: "S3",
          deletion_state: "ACTIVE",
        },
      ]);
      expect((await s3.statObject("media", key)).size).toBe(buffer.length);
    } finally {
      await s3.removeObject("media", key);
    }
  },
);
