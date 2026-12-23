import { ProjectResolver, ProjectOrganizationResolver } from "./ProjectResolver.js";
import { ProjectQueryResolver } from "./ProjectQueryResolver.js";
import { ProjectConnectionResolver } from "./ProjectConnectionResolver.js";
import { ProjectMutationResolver } from "./ProjectMutationResolver.js";
import {
  ApplicationAuthConfigurationResolver,
  ApplicationAuthEmailDeliveryConfigurationResolver,
  ApplicationAuthMethodResolver,
  ApplicationAuthProtocolUrlsResolver,
  ApplicationAuthProviderCallbackUrlResolver,
  ApplicationAuthTrustedOriginResolver,
} from "./ApplicationAuthResolver.js";
import { ApplicationConnectionResolver } from "./ApplicationConnectionResolver.js";
import { ApplicationMutationResolver } from "./ApplicationMutationResolver.js";
import { ApplicationOAuthClientConnectionResolver } from "./ApplicationOAuthClientConnectionResolver.js";
import { ApplicationOAuthClientResolver } from "./ApplicationOAuthClientResolver.js";
import { ApplicationAuthProviderResolver } from "./ApplicationProviderResolver.js";
import { ApplicationResolver, ResourceManagementResolver } from "./ApplicationResolver.js";
import { ApplicationUserConnectionResolver } from "./ApplicationUserConnectionResolver.js";
import {
  ApplicationUserLinkedAccountResolver,
  ApplicationUserResolver,
  ApplicationUserSecurityMetadataResolver,
} from "./ApplicationUserResolver.js";
import { MemberResolver } from "./MemberResolver.js";
import { MembershipResolver } from "./MembershipResolver.js";
import { OrganizationConnectionResolver } from "./OrganizationConnectionResolver.js";
import { OrganizationMutationResolver } from "./OrganizationMutationResolver.js";
import { OrganizationQueryResolver } from "./OrganizationQueryResolver.js";
import {
  OrganizationMemberResolver,
  OrganizationMemberEdgeResolver,
  OrganizationMemberConnectionResolver,
} from "./OrganizationMemberResolver.js";
import { OrganizationResolver } from "./OrganizationResolver.js";
import { RoleResolver } from "./RoleResolver.js";
import { UserMutationResolver } from "./UserMutationResolver.js";
import { UserQueryResolver } from "./UserQueryResolver.js";
import { UserResolver } from "./UserResolver.js";
import { createResolverRegistry } from "@zaytra/graphql-resolver";
import type { ServiceContext } from "../../context/types.js";

export const getResolverRegistry = createResolverRegistry<ServiceContext>()({
  project: ProjectResolver,
  projectFromOrganization: ProjectOrganizationResolver,
  projectQuery: ProjectQueryResolver,
  projectConnection: ProjectConnectionResolver,
  projectMutation: ProjectMutationResolver,
  application: ApplicationResolver,
  applicationAuthConfiguration: ApplicationAuthConfigurationResolver,
  applicationAuthEmailDeliveryConfiguration: ApplicationAuthEmailDeliveryConfigurationResolver,
  applicationAuthMethod: ApplicationAuthMethodResolver,
  applicationAuthProtocolUrls: ApplicationAuthProtocolUrlsResolver,
  applicationAuthProvider: ApplicationAuthProviderResolver,
  applicationAuthProviderCallbackUrl: ApplicationAuthProviderCallbackUrlResolver,
  applicationAuthTrustedOrigin: ApplicationAuthTrustedOriginResolver,
  applicationConnection: ApplicationConnectionResolver,
  applicationMutation: ApplicationMutationResolver,
  applicationOAuthClient: ApplicationOAuthClientResolver,
  applicationOAuthClientConnection: ApplicationOAuthClientConnectionResolver,
  applicationUser: ApplicationUserResolver,
  applicationUserConnection: ApplicationUserConnectionResolver,
  applicationUserLinkedAccount: ApplicationUserLinkedAccountResolver,
  applicationUserSecurityMetadata: ApplicationUserSecurityMetadataResolver,
  member: MemberResolver,
  membership: MembershipResolver,
  organization: OrganizationResolver,
  organizationMember: OrganizationMemberResolver,
  organizationMemberEdge: OrganizationMemberEdgeResolver,
  organizationMemberConnection: OrganizationMemberConnectionResolver,
  organizationConnection: OrganizationConnectionResolver,
  organizationMutation: OrganizationMutationResolver,
  organizationQuery: OrganizationQueryResolver,
  resourceManagement: ResourceManagementResolver,
  role: RoleResolver,
  user: UserResolver,
  userMutation: UserMutationResolver,
  userQuery: UserQueryResolver,
});

export type IAMResolverRegistry = ReturnType<typeof getResolverRegistry>;
