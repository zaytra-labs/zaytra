import { createCachedLoader } from "@zaytra/graphql-resolver";
import type DataLoader from "dataloader";
import { userById } from "../cache/queries.js";
import type { User } from "../repositories/user/UserRepository.js";
import type { Repository } from "../repositories/Repository.js";
import { MemberLoader } from "./MemberLoader.js";
import { RoleLoader } from "./RoleLoader.js";
import { ApplicationLoader } from "./ApplicationLoader.js";
import { ApplicationAuthAdminLoader } from "./ApplicationAuthAdminLoader.js";
import { ApplicationUserLoader } from "./ApplicationUserLoader.js";
import { ServiceLinkedResourceLoader } from "./ServiceLinkedResourceLoader.js";

/**
 * Loader - aggregates all data loaders for IAM service
 * Create new instance per request for proper batching
 */
export class Loader {
  readonly user: DataLoader<string, User | null>;
  public readonly member: MemberLoader["member"];
  public readonly role: RoleLoader["role"];
  public readonly rolePermissions: RoleLoader["rolePermissions"];
  public readonly rolesByDomain: RoleLoader["rolesByDomain"];
  public readonly application: ApplicationLoader["application"];
  public readonly applicationAuthAdmin: ApplicationAuthAdminLoader["applicationAuthAdmin"];
  public readonly applicationUser: ApplicationUserLoader["applicationUser"];
  public readonly applicationUserSecurity: ApplicationUserLoader["applicationUserSecurity"];
  public readonly serviceLinkedResource: ServiceLinkedResourceLoader["serviceLinkedResource"];

  constructor(repository: Repository) {
    this.user = createCachedLoader(userById, async (ids) => {
      const users = await repository.user.findByIds([...ids]);
      return ids.map((id) => users.get(id) ?? null);
    });
    const memberLoader = new MemberLoader(repository);
    const roleLoader = new RoleLoader(repository, repository.casbin);
    const applicationLoader = new ApplicationLoader(repository);
    const applicationAuthAdminLoader = new ApplicationAuthAdminLoader(repository);
    const applicationUserLoader = new ApplicationUserLoader(repository);
    const serviceLinkedResourceLoader = new ServiceLinkedResourceLoader(repository);

    this.member = memberLoader.member;
    this.role = roleLoader.role;
    this.rolePermissions = roleLoader.rolePermissions;
    this.rolesByDomain = roleLoader.rolesByDomain;
    this.application = applicationLoader.application;
    this.applicationAuthAdmin = applicationAuthAdminLoader.applicationAuthAdmin;
    this.applicationUser = applicationUserLoader.applicationUser;
    this.applicationUserSecurity = applicationUserLoader.applicationUserSecurity;
    this.serviceLinkedResource = serviceLinkedResourceLoader.serviceLinkedResource;
  }
}
