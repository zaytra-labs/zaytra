import { randomUUID } from "node:crypto";
import { query } from "../../fixtures/database.js";
import { session } from "../../fixtures/session.js";
import { expect, zaytraTest } from "../../fixtures/testing.js";
import { projectState } from "../../fixtures/project.js";

zaytraTest(
  {
    sc: "SC-pc14",
    aspect: "idempotency",
    title: "IAM compensation without a provision ID fences late group creation",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const { business } = endpoints.databases;
    const project = await projectState(business, owner.project.name);
    const [member] = await query(
      business,
      "SELECT user_id FROM iam.organization_member WHERE organization_id=$1 AND is_owner",
      [project.organization_id],
    );
    for (const withProvision of [false, true]) {
      const params = {
        projectId: randomUUID(),
        organizationId: project.organization_id,
        userId: member.user_id,
      };
      const call = async (action: string, extra = {}) => {
        const response = await request.post(`${endpoints.proxy}/__test/actions/call`, {
          data: { action, callerService: "iam", params: { ...params, ...extra } },
        });
        return response.json();
      };
      const provision = await call(
        "media.provisionProjectAssetGroup",
        withProvision ? { provisionId: randomUUID() } : {},
      );
      expect(provision.result.userErrors).toEqual([]);
      const removed = await call("media.removeProjectAssetGroup");
      expect(removed.result).toMatchObject({
        deletedAssetGroupId: provision.result.assetGroup.id,
        userErrors: [],
      });
      expect((await call("media.removeProjectAssetGroup")).result).toMatchObject({
        deletedAssetGroupId: null,
        userErrors: [],
      });
      expect((await call("media.provisionProjectAssetGroup")).error.message).toContain(
        "MEDIA_OWNER_CLOSED",
      );
      expect(
        await query(
          business,
          "SELECT closed FROM media.asset_group_provision WHERE owner_type='project' AND owner_id=$1",
          [params.projectId],
        ),
      ).toEqual([{ closed: true }]);
      expect(
        await query(
          business,
          "SELECT id FROM media.asset_groups WHERE owner_type='project' AND owner_id=$1",
          [params.projectId],
        ),
      ).toEqual([]);
    }
  },
);
