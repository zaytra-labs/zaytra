import {
  PreloadNotFoundError,
  SubgraphReference,
  TypeAuthorizationError,
} from "@zaytra/graphql-resolver";
import {
  decodeGlobalIdByType,
  encodeGlobalIdByType,
  GlobalIdEntity,
} from "@zaytra/graphql-global-id";
import type { ApplicationAdminRecord } from "../../repositories/ApplicationRepository.js";
import { ApplicationOAuthClientManagementError } from "../../services/ApplicationOAuthClientManagementService.js";
import { IAM_SERVICE_LINKED_RESOURCE_KIND } from "../../service-linked/resources.js";
import { IAMType } from "./IAMType.js";
import { mapApplicationOAuthClientConnectionInput } from "./ApplicationOAuthClientConnectionResolver.js";
import { readOAuthClients } from "./oauthClientRead.js";
import { mapApplicationUserConnectionInput } from "./ApplicationUserConnectionResolver.js";

export interface ApplicationResolverInput {
  id: string;
  organizationId?: string | null;
  applicationsReadAuthorized?: boolean;
}

/** Application realm type resolver. */
@SubgraphReference((reference: { id: string }) => ({
  id: decodeGlobalIdByType(reference.id, GlobalIdEntity.Application),
}))
export class ApplicationResolver extends IAMType<ApplicationResolverInput, ApplicationAdminRecord> {
  private applicationAuthReadAuthorization?: Promise<void>;

  async $preload() {
    const application = await this.$ctx.loaders.application.load({
      id: this.$props.id,
      organizationId: this.$props.organizationId,
    });
    if (!application) {
      throw new PreloadNotFoundError("Application not found");
    }
    if (!this.$props.applicationsReadAuthorized) {
      const authorized = await this.authProvider.authorize({
        organizationId: application.organizationId,
        domain: "org",
        resource: "org.applications",
        action: "read",
      });
      if (!authorized) {
        throw new PreloadNotFoundError("Application not found");
      }
    }
    return application;
  }

  id() {
    return encodeGlobalIdByType(this.$props.id, GlobalIdEntity.Application);
  }

  async organizationId() {
    return encodeGlobalIdByType(await this.$get("organizationId"), GlobalIdEntity.Organization);
  }

  async organization() {
    return this.resolvers.organization(await this.$get("organizationId"));
  }

  async name() {
    return this.$get("name");
  }

  async displayName() {
    return this.$get("displayName");
  }

  async description() {
    return this.$get("description");
  }

  async status() {
    return (await this.$get("status")).toUpperCase();
  }

  async resource() {
    await this.assertApplicationAuthReadAuthorized();
    return this.$get("resource");
  }

  async revision() {
    return this.$get("revision");
  }

  async management() {
    const resource = {
      organizationId: await this.$get("organizationId"),
      resourceKind: IAM_SERVICE_LINKED_RESOURCE_KIND.application,
      resourceId: this.$props.id,
    };
    const [managementMode, binding] = await Promise.all([
      this.$ctx.kernel.getServices().repository.serviceLinkedResource.findManagementMode(resource),
      this.$ctx.loaders.serviceLinkedResource.load(resource),
    ]);
    if (!managementMode) {
      throw new Error("Application resource management state is missing");
    }
    if (
      (managementMode === "service" && !binding) ||
      (managementMode === "organization" && binding)
    ) {
      throw new Error("Application resource management state is inconsistent");
    }
    return this.resolvers.resourceManagement(
      managementMode === "service" && binding
        ? {
            mode: "SERVICE",
            linkedService: binding.linkedService,
            linkedOwnerType: binding.linkedOwnerType,
            linkedOwnerId: binding.linkedOwnerId,
            mutableFromOrganizationAdmin: false,
          }
        : {
            mode: "ORGANIZATION",
            linkedService: null,
            linkedOwnerType: null,
            linkedOwnerId: null,
            mutableFromOrganizationAdmin: true,
          },
    );
  }

  async auth() {
    return this.resolvers.applicationAuthConfiguration({
      organizationId: await this.$get("organizationId"),
      applicationId: this.$props.id,
    });
  }

  async oauthClient(args: { clientId: string }) {
    try {
      const client = await readOAuthClients(
        this.$ctx.kernel.applicationOAuthClientManagement.get(
          {
            organizationId: await this.$get("organizationId"),
            applicationId: this.$props.id,
            clientId: args.clientId,
          },
          this.adminActor(),
        ),
      );
      return this.resolvers.applicationOAuthClient(client);
    } catch (error) {
      if (
        error instanceof ApplicationOAuthClientManagementError &&
        error.code === "OAUTH_CLIENT_NOT_FOUND"
      ) {
        return null;
      }
      throw error;
    }
  }

  async oauthClients(args: Parameters<typeof mapApplicationOAuthClientConnectionInput>[2]) {
    return this.resolvers.applicationOAuthClientConnection(
      mapApplicationOAuthClientConnectionInput(
        await this.$get("organizationId"),
        this.$props.id,
        args,
      ),
    );
  }

  async user(args: { id: string }) {
    return this.resolvers.applicationUser({
      organizationId: await this.$get("organizationId"),
      applicationId: this.$props.id,
      userId: decodeGlobalIdByType(args.id, GlobalIdEntity.ApplicationUser),
    });
  }

  async users(args: Parameters<typeof mapApplicationUserConnectionInput>[2]) {
    return this.resolvers.applicationUserConnection(
      mapApplicationUserConnectionInput(await this.$get("organizationId"), this.$props.id, args),
    );
  }

  async createdAt() {
    return this.$get("createdAt");
  }

  async updatedAt() {
    return this.$get("updatedAt");
  }

  async archivedAt() {
    return this.$get("archivedAt");
  }

  private adminActor() {
    return {
      id: this.$ctx.currentUser?.id ?? "",
      requestId: this.$ctx.requestId,
    };
  }

  private assertApplicationAuthReadAuthorized(): Promise<void> {
    this.applicationAuthReadAuthorization ??= this.$get("organizationId")
      .then((organizationId) =>
        this.authProvider.authorize({
          organizationId,
          domain: "org",
          resource: "org.application-auth",
          action: "read",
        }),
      )
      .then((authorized) => {
        if (!authorized) {
          throw new TypeAuthorizationError("org.application-auth", "read");
        }
      });
    return this.applicationAuthReadAuthorization;
  }
}

/** Application create payload resolver. */
interface ApplicationPayloadValue {
  application: ApplicationResolver | null;
  operationResults?: readonly unknown[];
  userErrors: readonly unknown[];
}

export class ApplicationCreatePayloadResolver extends IAMType<ApplicationPayloadValue> {
  application() {
    return this.$props.application;
  }

  userErrors() {
    return this.$props.userErrors;
  }
}

/** Application update payload resolver. */
export class ApplicationUpdatePayloadResolver extends IAMType<ApplicationPayloadValue> {
  application() {
    return this.$props.application;
  }

  operationResults() {
    return this.$props.operationResults ?? [];
  }

  userErrors() {
    return this.$props.userErrors;
  }
}

/** Application archive payload resolver. */
export class ApplicationArchivePayloadResolver extends IAMType<ApplicationPayloadValue> {
  application() {
    return this.$props.application;
  }

  userErrors() {
    return this.$props.userErrors;
  }
}

interface ResourceManagementValue {
  mode: "ORGANIZATION" | "SERVICE";
  linkedService: string | null;
  linkedOwnerType: string | null;
  linkedOwnerId: string | null;
  mutableFromOrganizationAdmin: boolean;
}

export class ResourceManagementResolver extends IAMType<ResourceManagementValue> {
  mode() {
    return this.$props.mode;
  }

  linkedService() {
    return this.$props.linkedService;
  }

  linkedOwnerType() {
    return this.$props.linkedOwnerType;
  }

  linkedOwnerId() {
    return this.$props.linkedOwnerId;
  }

  mutableFromOrganizationAdmin() {
    return this.$props.mutableFromOrganizationAdmin;
  }
}
