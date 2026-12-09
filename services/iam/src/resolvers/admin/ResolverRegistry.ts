import {
  ApplicationAuthBrandingResolver,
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
import {
  ApplicationAuthProviderResolver,
  ApplicationAuthProviderValidationResolver,
} from "./ApplicationProviderResolver.js";
import { ApplicationQueryResolver } from "./ApplicationQueryResolver.js";
import { ApplicationResolver, ResourceManagementResolver } from "./ApplicationResolver.js";
import { ApplicationUserConnectionResolver } from "./ApplicationUserConnectionResolver.js";
import {
  ApplicationUserLinkedAccountResolver,
  ApplicationUserResolver,
  ApplicationUserSecurityMetadataResolver,
} from "./ApplicationUserResolver.js";
import { AuthMutationResolver } from "./AuthMutationResolver.js";
import { MemberResolver } from "./MemberResolver.js";
import { MembershipResolver } from "./MembershipResolver.js";
import { OrganizationConnectionResolver } from "./OrganizationConnectionResolver.js";
import { OrganizationMutationResolver } from "./OrganizationMutationResolver.js";
import { OrganizationQueryResolver } from "./OrganizationQueryResolver.js";
import { OrganizationResolver } from "./OrganizationResolver.js";
import { RoleMutationResolver } from "./RoleMutationResolver.js";
import { RoleResolver } from "./RoleResolver.js";
import { SessionResolver } from "./SessionResolver.js";
import { UserMutationResolver } from "./UserMutationResolver.js";
import { UserQueryResolver } from "./UserQueryResolver.js";
import { UserResolver } from "./UserResolver.js";
import { createResolverRegistry } from "@zaytra/graphql-resolver";
import type { ServiceContext } from "../../context/types.js";

export const getResolverRegistry = createResolverRegistry<ServiceContext>()({
  application: ApplicationResolver,
  applicationAuthBranding: ApplicationAuthBrandingResolver,
  applicationAuthConfiguration: ApplicationAuthConfigurationResolver,
  applicationAuthEmailDeliveryConfiguration: ApplicationAuthEmailDeliveryConfigurationResolver,
  applicationAuthMethod: ApplicationAuthMethodResolver,
  applicationAuthProtocolUrls: ApplicationAuthProtocolUrlsResolver,
  applicationAuthProvider: ApplicationAuthProviderResolver,
  applicationAuthProviderCallbackUrl: ApplicationAuthProviderCallbackUrlResolver,
  applicationAuthProviderValidation: ApplicationAuthProviderValidationResolver,
  applicationAuthTrustedOrigin: ApplicationAuthTrustedOriginResolver,
  applicationConnection: ApplicationConnectionResolver,
  applicationMutation: ApplicationMutationResolver,
  applicationOAuthClient: ApplicationOAuthClientResolver,
  applicationOAuthClientConnection: ApplicationOAuthClientConnectionResolver,
  applicationQuery: ApplicationQueryResolver,
  applicationUser: ApplicationUserResolver,
  applicationUserConnection: ApplicationUserConnectionResolver,
  applicationUserLinkedAccount: ApplicationUserLinkedAccountResolver,
  applicationUserSecurityMetadata: ApplicationUserSecurityMetadataResolver,
  authMutation: AuthMutationResolver,
  member: MemberResolver,
  membership: MembershipResolver,
  organization: OrganizationResolver,
  organizationConnection: OrganizationConnectionResolver,
  organizationMutation: OrganizationMutationResolver,
  organizationQuery: OrganizationQueryResolver,
  resourceManagement: ResourceManagementResolver,
  role: RoleResolver,
  roleMutation: RoleMutationResolver,
  session: SessionResolver,
  user: UserResolver,
  userMutation: UserMutationResolver,
  userQuery: UserQueryResolver,
});

export type IAMResolverRegistry = ReturnType<typeof getResolverRegistry>;
