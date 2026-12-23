import { PreloadNotFoundError } from "@zaytra/graphql-resolver";
import { IAMType } from "./IAMType.js";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import type { RoleView } from "../../repositories/organization/roleViews.js";
import type { RoleKey } from "../../loaders/RoleLoader.js";

export interface RoleInput extends RoleKey {
  view?: RoleView;
}

export class RoleResolver extends IAMType<RoleInput, RoleView> {
  async $preload(): Promise<RoleView> {
    const { organizationId, domain, name, roleId, view } = this.$props;
    if (this.$ctx.adminContext?.organizationId !== organizationId) {
      throw new PreloadNotFoundError("Role organization not found");
    }
    const row =
      view ?? (await this.$ctx.loaders.role.load({ organizationId, domain, name, roleId }));
    if (
      !row ||
      row.organizationId !== organizationId ||
      row.domain !== domain ||
      row.name !== name ||
      (roleId !== undefined && roleId !== row.id)
    ) {
      throw new PreloadNotFoundError(
        `Role not found: org=${organizationId}, domain=${domain}, name=${name}`,
      );
    }
    return row;
  }

  async id() {
    const id = (await this.$data).id;
    return encodeGlobalIdByType(id, GlobalIdEntity.Role);
  }

  domain() {
    return this.$props.domain;
  }

  name() {
    return this.$props.name;
  }

  async displayName() {
    return (await this.$data).displayName ?? this.$props.name;
  }

  async description() {
    return (await this.$data).description;
  }

  async isSystem() {
    return (await this.$data).isSystem;
  }

  async permissions() {
    return (await this.$data).permissions;
  }

  async createdAt() {
    return (await this.$data).createdAt;
  }

  async updatedAt() {
    return (await this.$data).updatedAt;
  }
}
