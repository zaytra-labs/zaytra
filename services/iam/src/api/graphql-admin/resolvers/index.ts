import { timestampFields } from "@zaytra/graphql-admin-foundation";
import { ApolloQuery, ApolloMutation, bindResolverRegistry } from "@zaytra/graphql-resolver";
import { composeRootFields } from "@zaytra/graphql-admin-foundation";
import { UserQueryResolver } from "../../../resolvers/admin/UserQueryResolver.js";
import { ProjectQueryResolver } from "../../../resolvers/admin/ProjectQueryResolver.js";
import { OrganizationQueryResolver } from "../../../resolvers/admin/OrganizationQueryResolver.js";
import { UserMutationResolver } from "../../../resolvers/admin/UserMutationResolver.js";
import { OrganizationMutationResolver } from "../../../resolvers/admin/OrganizationMutationResolver.js";
import { ApplicationMutationResolver } from "../../../resolvers/admin/ApplicationMutationResolver.js";
import { ProjectMutationResolver } from "../../../resolvers/admin/ProjectMutationResolver.js";
import { IAMType } from "../../../resolvers/admin/IAMType.js";
import { getResolverRegistry } from "../../../resolvers/admin/ResolverRegistry.js";
import {
  OrganizationMemberResolver,
  OrganizationMemberEdgeResolver,
  OrganizationMemberConnectionResolver,
} from "../../../resolvers/admin/OrganizationMemberResolver.js";
import {
  ApplicationCreatePayloadResolver,
  ApplicationUpdatePayloadResolver,
  ApplicationArchivePayloadResolver,
  ResourceManagementResolver,
} from "../../../resolvers/admin/ApplicationResolver.js";
import { ApplicationConnectionResolver } from "../../../resolvers/admin/ApplicationConnectionResolver.js";
import {
  ApplicationAuthConfigurationResolver,
  ApplicationAuthMethodResolver,
  ApplicationAuthTrustedOriginResolver,
  ApplicationAuthProviderCallbackUrlResolver,
  ApplicationAuthProtocolUrlsResolver,
  ApplicationAuthEmailDeliveryConfigurationResolver,
  ApplicationAuthUpdatePayloadResolver,
  ApplicationAuthMethodPayloadResolver,
} from "../../../resolvers/admin/ApplicationAuthResolver.js";
import {
  ApplicationAuthProviderResolver,
  ApplicationAuthProviderPayloadResolver,
} from "../../../resolvers/admin/ApplicationProviderResolver.js";
import {
  ApplicationOAuthClientResolver,
  ApplicationOAuthClientPayloadResolver,
  ApplicationOAuthClientSecretRotatePayloadResolver,
} from "../../../resolvers/admin/ApplicationOAuthClientResolver.js";
import { ApplicationOAuthClientConnectionResolver } from "../../../resolvers/admin/ApplicationOAuthClientConnectionResolver.js";
import {
  ApplicationUserResolver,
  ApplicationUserSecurityMetadataResolver,
  ApplicationUserLinkedAccountResolver,
  ApplicationUserPayloadResolver,
  ApplicationUserSessionsRevokeAllPayloadResolver,
  ApplicationUserAccountUnlinkPayloadResolver,
} from "../../../resolvers/admin/ApplicationUserResolver.js";
import { ApplicationUserConnectionResolver } from "../../../resolvers/admin/ApplicationUserConnectionResolver.js";
import { typeResolvers } from "./types.js";

bindResolverRegistry(IAMType, getResolverRegistry);

export const resolvers = {
  ProjectDeletePayload: timestampFields("cutoffAt", "purgeDeadlineAt"),
  OrganizationDeletePayload: timestampFields("cutoffAt", "purgeDeadlineAt"),
  Query: composeRootFields(
    ApolloQuery(UserQueryResolver, "currentUser", "tenantInstance", "authorizationCheck"),
    ApolloQuery(ProjectQueryResolver, "projects", "currentProject"),
    ApolloQuery(OrganizationQueryResolver, "ownershipOffers", "organization", "organizations"),
  ),
  Mutation: composeRootFields(
    ApolloMutation(UserMutationResolver, "userUpdate"),
    ApolloMutation(
      OrganizationMutationResolver,
      "organizationCreate",
      "proposeOwnership",
      "organizationUpdate",
      "organizationDelete",
    ),
    ApolloMutation(ApplicationMutationResolver, "applicationCreate", "applicationUpdate"),
    ApolloMutation(ProjectMutationResolver, "projectCreate", "projectUpdate", "projectDelete"),
  ),

  // Type resolvers with @ResolveReference decorator
  OrganizationMember: OrganizationMemberResolver,
  OrganizationMemberEdge: OrganizationMemberEdgeResolver,
  OrganizationMemberConnection: OrganizationMemberConnectionResolver,
  ResourceManagement: ResourceManagementResolver,
  ApplicationConnection: ApplicationConnectionResolver,
  ApplicationCreatePayload: ApplicationCreatePayloadResolver,
  ApplicationUpdatePayload: ApplicationUpdatePayloadResolver,
  ApplicationArchivePayload: ApplicationArchivePayloadResolver,
  ApplicationAuthConfiguration: ApplicationAuthConfigurationResolver,
  ApplicationAuthMethod: ApplicationAuthMethodResolver,
  ApplicationAuthTrustedOrigin: ApplicationAuthTrustedOriginResolver,
  ApplicationAuthProviderCallbackUrl: ApplicationAuthProviderCallbackUrlResolver,
  ApplicationAuthProtocolUrls: ApplicationAuthProtocolUrlsResolver,
  ApplicationAuthEmailDeliveryConfiguration: ApplicationAuthEmailDeliveryConfigurationResolver,
  ApplicationAuthUpdatePayload: ApplicationAuthUpdatePayloadResolver,
  ApplicationAuthMethodPayload: ApplicationAuthMethodPayloadResolver,
  ApplicationAuthProvider: ApplicationAuthProviderResolver,
  ApplicationAuthProviderPayload: ApplicationAuthProviderPayloadResolver,
  ApplicationOAuthClient: ApplicationOAuthClientResolver,
  ApplicationOAuthClientConnection: ApplicationOAuthClientConnectionResolver,
  ApplicationOAuthClientPayload: ApplicationOAuthClientPayloadResolver,
  ApplicationOAuthClientSecretRotatePayload: ApplicationOAuthClientSecretRotatePayloadResolver,
  ApplicationUser: ApplicationUserResolver,
  ApplicationUserSecurityMetadata: ApplicationUserSecurityMetadataResolver,
  ApplicationUserLinkedAccount: ApplicationUserLinkedAccountResolver,
  ApplicationUserConnection: ApplicationUserConnectionResolver,
  ApplicationUserPayload: ApplicationUserPayloadResolver,
  ApplicationUserSessionsRevokeAllPayload: ApplicationUserSessionsRevokeAllPayloadResolver,
  ApplicationUserAccountUnlinkPayload: ApplicationUserAccountUnlinkPayloadResolver,

  // Type resolvers for scalars, interfaces, and federation references
  // (includes Membership with __resolveReference)
  ...typeResolvers,
};
