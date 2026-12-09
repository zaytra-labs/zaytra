import { ApolloMutation } from "@zaytra/graphql-resolver";
import { MediaType } from "./MediaType.js";
import { MediaMutationResolver } from "./MediaMutationResolver.js";
import { FileUploadScript } from "../../scripts/file/index.js";
import type { MutationProfileAvatarUploadArgs } from "../../api/graphql-admin/generated/types.js";

/**
 * Root Mutation resolver.
 * Decorated with @ApolloMutation to create Apollo-compatible resolver proxy.
 */
@ApolloMutation
export class MutationResolver extends MediaType<Record<string, never>> {
  /**
   * Entry point for media-related mutations.
   * Returns namespace resolver that handles all media mutations.
   */
  mediaMutation() {
    return this.resolvers.mediaMutation({});
  }

  async profileAvatarUpload({ input }: MutationProfileAvatarUploadArgs) {
    if (!this.$ctx.hasUser) {
      return {
        file: null,
        userErrors: [
          {
            code: "UNAUTHENTICATED",
            message: "You must be logged in to upload a profile avatar",
            field: null,
          },
        ],
      };
    }

    const result = await this.$ctx.kernel.runScript(FileUploadScript, {
      file: input.file,
      altText: input.altText ?? undefined,
      owner: { type: "user_profile", id: this.$ctx.user.id },
    });
    return {
      file: result.file ? this.resolvers.fileAny(result.file.id) : null,
      userErrors: result.userErrors,
    };
  }
}
