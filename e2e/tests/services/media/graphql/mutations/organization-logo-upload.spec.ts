import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import {
  OrganizationLogoDocument,
  OrganizationLogoUploadDocument,
  ProfileAvatarUploadDocument,
} from "../../../../../codegen/graphql.js";
import { query } from "../../../../../fixtures/database.js";
import { graphql } from "../../../../../fixtures/graphql.js";
import { fileId, image, objectKey, sendUpload } from "../../../../../fixtures/media.js";
import { memberSession, membership } from "../../../../../fixtures/membership.js";
import { mediaStorage, storageReady } from "../../../../../fixtures/storage.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";

zaytraTest(
  {
    sc: ["SC-u5lg", "SC-u5lh"],
    surfaces: ["Mutation.organizationLogoUpload", "Mutation.organizationUpdate"],
    aspects: ["happy-path", "auth-forbidden"],
    title: "a logo belongs to the organization and needs the permission to edit it",
  },
  async ({ request, endpoints }) => {
    const { owner, id, update, apply, invite } = await membership(request, endpoints);
    const member = await memberSession(request, endpoints);
    await invite(member.user.email, "org", "member");
    // The organization is enough: no project is selected.
    const scope = { authorization: owner.headers.authorization, "x-organization-id": id };
    const s3 = await mediaStorage();
    const file = { name: "logo.png", mimeType: "image/png", buffer: await image("#fedcba") };
    const uploadLogo = (headers: Record<string, string>) =>
      sendUpload(
        request,
        endpoints.gateway,
        OrganizationLogoUploadDocument,
        { input: { file: null } },
        "variables.input.file",
        file,
        headers,
      );
    const organizationId = decodeGlobalIdByType(id, GlobalIdEntity.Organization);
    const state = async () => ({
      files: await query(
        endpoints.databases.business,
        `SELECT f.id FROM media.files f JOIN media.asset_groups g ON g.id=f.asset_group_id
         WHERE g.owner_type='organization' AND g.owner_id=$1`,
        [organizationId],
      ),
      objects: (await s3.listObjectsV2("media", "", true).toArray()).length,
    });

    await storageReady(endpoints.databases.business, organizationId);
    const before = await state();
    expect(before.files).toEqual([]);
    const denied = await uploadLogo({
      ...scope,
      authorization: member.headers.authorization,
    });
    expect(denied.body.data?.organizationLogoUpload ?? null).toBeNull();
    expect(denied.body.errors).toMatchObject([{ extensions: { code: "FORBIDDEN" } }]);
    expect(await state()).toEqual(before);

    const keys: string[] = [];
    try {
      const uploaded = await uploadLogo(scope);
      expect(uploaded.body.errors).toBeUndefined();
      const { file: logo, userErrors } = uploaded.body.data!.organizationLogoUpload;
      expect(userErrors).toEqual([]);
      keys.push(objectKey(logo!.originUrl!));
      expect((await state()).files).toEqual([{ id: fileId(logo!.id) }]);
      await apply({ fields: { logoId: logo!.id } });
      const saved = async () =>
        (await graphql(request, endpoints.gateway, OrganizationLogoDocument, { id }, scope))
          .organization?.logo;
      expect(await saved()).toEqual({ id: logo!.id, originUrl: logo!.originUrl });
      expect((await request.get(logo!.originUrl!)).status()).toBe(200);

      const avatar = await sendUpload(
        request,
        endpoints.gateway,
        ProfileAvatarUploadDocument,
        { input: { file: null } },
        "variables.input.file",
        file,
        scope,
      );
      const personal = avatar.body.data!.profileAvatarUpload.file!;
      keys.push(objectKey(personal.originUrl!));
      expect(await update({ fields: { logoId: personal.id } })).toMatchObject({
        organization: null,
        userErrors: [{ code: "MEDIA_FILE_FORBIDDEN", field: ["operations", "fields", "logoId"] }],
      });
      expect(await saved()).toEqual({ id: logo!.id, originUrl: logo!.originUrl });
    } finally {
      await s3.removeObjects("media", keys);
    }
  },
);
