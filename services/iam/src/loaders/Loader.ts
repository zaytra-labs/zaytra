import type { Project } from "../repositories/models/project.js";
import type { Organization } from "../repositories/models/authorization.js";
import type {
  ApplicationConnectionInput,
  ApplicationConnectionResult,
} from "../repositories/ApplicationRepository.js";
import DataLoader from "dataloader";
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
  readonly organization: DataLoader<string, Organization | null>;
  readonly applications: DataLoader<ApplicationConnectionInput, ApplicationConnectionResult>;
  readonly project: {
    load(key: { id: string; organizationId: string }): Promise<Project | null>;
    clearAll(): void;
  };
  readonly user: DataLoader<string, User | null>;
  public readonly member: MemberLoader["member"];
  public readonly role: RoleLoader["role"];
  public readonly rolesByDomain: RoleLoader["rolesByDomain"];
  public readonly application: ApplicationLoader["application"];
  public readonly applicationAuthAdmin: ApplicationAuthAdminLoader["applicationAuthAdmin"];
  public readonly applicationUser: ApplicationUserLoader["applicationUser"];
  public readonly applicationUserSecurity: ApplicationUserLoader["applicationUserSecurity"];
  public readonly serviceLinkedResource: ServiceLinkedResourceLoader["serviceLinkedResource"];

  constructor(repository: Repository, organizationId?: string | null) {
    this.organization = new DataLoader<string, Organization | null>(async (ids) => {
      const byId = await repository.organization.findByIds(ids);
      return ids.map((id) => byId.get(id) ?? null);
    });
    this.applications = new DataLoader<ApplicationConnectionInput, ApplicationConnectionResult>(
      (inputs) => repository.application.getConnections(inputs),
      { cache: false },
    );
    const projectLoader = new DataLoader<
      { id: string; organizationId: string },
      Project | null,
      string
    >(
      async (keys) => {
        if (!organizationId) {
          return keys.map(() => null);
        }
        const projects = await repository.project.getByIds(
          keys.map((key) => key.id),
          organizationId,
        );
        const rows = new Map(projects.map((row) => [row.id, row]));
        return keys.map((key) => rows.get(key.id) ?? null);
      },
      { cacheKeyFn: (key) => key.id },
    );
    this.project = {
      load: (key) =>
        organizationId && key.organizationId === organizationId
          ? projectLoader.load(key)
          : Promise.resolve(null),
      clearAll: () => {
        projectLoader.clearAll();
      },
    };
    this.user = new DataLoader<string, User | null>(async (ids) => {
      const users = await repository.user.findByIds([...ids]);
      return ids.map((id) => users.get(id) ?? null);
    });
    const memberLoader = new MemberLoader(repository);
    const roleLoader = new RoleLoader(repository, organizationId);
    const applicationLoader = new ApplicationLoader(repository);
    const applicationAuthAdminLoader = new ApplicationAuthAdminLoader(repository);
    const applicationUserLoader = new ApplicationUserLoader(repository);
    const serviceLinkedResourceLoader = new ServiceLinkedResourceLoader(repository);

    this.member = memberLoader.member;
    this.role = roleLoader.role;
    this.rolesByDomain = roleLoader.rolesByDomain;
    this.application = applicationLoader.application;
    this.applicationAuthAdmin = applicationAuthAdminLoader.applicationAuthAdmin;
    this.applicationUser = applicationUserLoader.applicationUser;
    this.applicationUserSecurity = applicationUserLoader.applicationUserSecurity;
    this.serviceLinkedResource = serviceLinkedResourceLoader.serviceLinkedResource;
  }
}
