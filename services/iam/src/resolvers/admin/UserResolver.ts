import { PreloadNotFoundError, SubgraphReference } from "@zaytra/graphql-resolver";
import {
  decodeGlobalIdByType,
  encodeGlobalIdByType,
  GlobalIdEntity,
} from "@zaytra/graphql-global-id";
import type { User } from "../../repositories/user/UserRepository.js";
import { IAMType } from "./IAMType.js";

/**
 * User resolver - resolves admin user domain interface
 * Uses local User type from UserRepository
 */
@SubgraphReference((reference: { __typename?: "User"; id: string }) =>
  decodeGlobalIdByType(reference.id, GlobalIdEntity.User),
)
export class UserResolver extends IAMType<string, User> {
  async $preload() {
    const user = await this.$ctx.loaders.user.load(this.$props);
    if (!user) {
      throw new PreloadNotFoundError(`User not found: ${this.$props}`);
    }
    return user;
  }

  id() {
    return encodeGlobalIdByType(this.$props, GlobalIdEntity.User);
  }

  async email() {
    return this.$get("email");
  }

  async emailVerified() {
    return this.$get("emailVerified") ?? false;
  }

  async firstName() {
    return this.$get("firstName");
  }

  async lastName() {
    return this.$get("lastName");
  }

  async avatar() {
    const imageId = await this.$get("image");
    if (!imageId) {
      return null;
    }
    // Return federation reference for File type with encoded Global ID
    return {
      __typename: "File" as const,
      id: encodeGlobalIdByType(imageId, GlobalIdEntity.File),
    };
  }

  async locale() {
    return this.$get("locale");
  }

  async isAdmin() {
    return this.$get("admin") ?? false;
  }

  async isForbidden() {
    // TODO: Add isForbidden field to user model
    return false;
  }

  async isDeleted() {
    // TODO: Add isDeleted field to user model
    return false;
  }

  createdAt() {
    return this.$get("createdAt");
  }

  updatedAt() {
    return this.$get("updatedAt");
  }

  async isProfileComplete() {
    const firstName = await this.$get("firstName");
    const lastName = await this.$get("lastName");
    return Boolean(firstName?.trim() && lastName?.trim());
  }
}
