import { TypePolicy } from "@zaytra/graphql-resolver";
import { MediaType } from "./MediaType.js";
import { FileUploadScript } from "../../scripts/file/index.js";
import type { MutationOrganizationLogoUploadArgs } from "../../api/graphql-admin/generated/types.js";

/** A logo belongs to the selected organization, so IAM can attach it to that organization only. */
@TypePolicy<OrganizationLogoMutationResolver>({
  resource: "org.profile",
  action: "write",
  organizationId: (resolver) => resolver.$ctx.adminContext?.organizationId ?? null,
  domain: "org",
})
export class OrganizationLogoMutationResolver extends MediaType<Record<string, never>> {
  async organizationLogoUpload({ input }: MutationOrganizationLogoUploadArgs) {
    const id = this.$ctx.adminContext?.organizationId;
    if (!id) {
      throw new Error("Organization not available in context");
    }
    const result = await this.$ctx.kernel.runScript(FileUploadScript, {
      file: input.file,
      altText: input.altText ?? undefined,
      owner: { type: "organization", id },
    });
    return {
      file: result.file ? this.resolvers.fileAny(result.file.id) : null,
      userErrors: result.userErrors,
    };
  }
}
