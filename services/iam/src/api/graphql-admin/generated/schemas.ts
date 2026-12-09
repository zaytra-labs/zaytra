import * as z from 'zod'
import * as types from './types.js'


type definedNonNullAny = {};

export const isDefinedNonNullAny = (v: any): v is definedNonNullAny => v !== undefined && v !== null;

export const definedNonNullAnySchema = z.any().refine((v) => isDefinedNonNullAny(v));

export const ActionSchema: z.ZodType<types.Action, types.Action> = z.enum(types.Action);

export const ApplicationAuthBackgroundColorSchema: z.ZodType<types.ApplicationAuthBackgroundColor, types.ApplicationAuthBackgroundColor> = z.enum(types.ApplicationAuthBackgroundColor);

export const ApplicationAuthMethodCapabilitySchema: z.ZodType<types.ApplicationAuthMethodCapability, types.ApplicationAuthMethodCapability> = z.enum(types.ApplicationAuthMethodCapability);

export const ApplicationAuthPrimaryColorSchema: z.ZodType<types.ApplicationAuthPrimaryColor, types.ApplicationAuthPrimaryColor> = z.enum(types.ApplicationAuthPrimaryColor);

export const ApplicationAuthProviderNameSchema: z.ZodType<types.ApplicationAuthProviderName, types.ApplicationAuthProviderName> = z.enum(types.ApplicationAuthProviderName);

export const ApplicationAuthProviderOperationActionSchema: z.ZodType<types.ApplicationAuthProviderOperationAction, types.ApplicationAuthProviderOperationAction> = z.enum(types.ApplicationAuthProviderOperationAction);

export const ApplicationAuthProviderValidationStatusSchema: z.ZodType<types.ApplicationAuthProviderValidationStatus, types.ApplicationAuthProviderValidationStatus> = z.enum(types.ApplicationAuthProviderValidationStatus);

export const ApplicationConsentModeSchema: z.ZodType<types.ApplicationConsentMode, types.ApplicationConsentMode> = z.enum(types.ApplicationConsentMode);

export const ApplicationLifecycleActionSchema: z.ZodType<types.ApplicationLifecycleAction, types.ApplicationLifecycleAction> = z.enum(types.ApplicationLifecycleAction);

export const ApplicationLifecycleStatusSchema: z.ZodType<types.ApplicationLifecycleStatus, types.ApplicationLifecycleStatus> = z.enum(types.ApplicationLifecycleStatus);

export const ApplicationOAuthClientEnvironmentSchema: z.ZodType<types.ApplicationOAuthClientEnvironment, types.ApplicationOAuthClientEnvironment> = z.enum(types.ApplicationOAuthClientEnvironment);

export const ApplicationOAuthClientOperationActionSchema: z.ZodType<types.ApplicationOAuthClientOperationAction, types.ApplicationOAuthClientOperationAction> = z.enum(types.ApplicationOAuthClientOperationAction);

export const ApplicationOAuthClientOrderFieldSchema: z.ZodType<types.ApplicationOAuthClientOrderField, types.ApplicationOAuthClientOrderField> = z.enum(types.ApplicationOAuthClientOrderField);

export const ApplicationOAuthClientTypeSchema: z.ZodType<types.ApplicationOAuthClientType, types.ApplicationOAuthClientType> = z.enum(types.ApplicationOAuthClientType);

export const ApplicationOAuthTokenEndpointAuthMethodSchema: z.ZodType<types.ApplicationOAuthTokenEndpointAuthMethod, types.ApplicationOAuthTokenEndpointAuthMethod> = z.enum(types.ApplicationOAuthTokenEndpointAuthMethod);

export const ApplicationOperationTypeSchema: z.ZodType<types.ApplicationOperationType, types.ApplicationOperationType> = z.enum(types.ApplicationOperationType);

export const ApplicationOrderFieldSchema: z.ZodType<types.ApplicationOrderField, types.ApplicationOrderField> = z.enum(types.ApplicationOrderField);

export const ApplicationRegistrationModeSchema: z.ZodType<types.ApplicationRegistrationMode, types.ApplicationRegistrationMode> = z.enum(types.ApplicationRegistrationMode);

export const ApplicationUserOperationActionSchema: z.ZodType<types.ApplicationUserOperationAction, types.ApplicationUserOperationAction> = z.enum(types.ApplicationUserOperationAction);

export const ApplicationUserOrderFieldSchema: z.ZodType<types.ApplicationUserOrderField, types.ApplicationUserOrderField> = z.enum(types.ApplicationUserOrderField);

export const ApplicationUserStatusSchema: z.ZodType<types.ApplicationUserStatus, types.ApplicationUserStatus> = z.enum(types.ApplicationUserStatus);

export const LocaleCodeSchema: z.ZodType<types.LocaleCode, types.LocaleCode> = z.enum(types.LocaleCode);

export const OrganizationMemberOperationActionSchema: z.ZodType<types.OrganizationMemberOperationAction, types.OrganizationMemberOperationAction> = z.enum(types.OrganizationMemberOperationAction);

export const OrganizationOperationTypeSchema: z.ZodType<types.OrganizationOperationType, types.OrganizationOperationType> = z.enum(types.OrganizationOperationType);

export const OrganizationOrderFieldSchema: z.ZodType<types.OrganizationOrderField, types.OrganizationOrderField> = z.enum(types.OrganizationOrderField);

export const ResourceManagementModeSchema: z.ZodType<types.ResourceManagementMode, types.ResourceManagementMode> = z.enum(types.ResourceManagementMode);

export const RoleOperationTypeSchema: z.ZodType<types.RoleOperationType, types.RoleOperationType> = z.enum(types.RoleOperationType);

export const SortDirectionSchema: z.ZodType<types.SortDirection, types.SortDirection> = z.enum(types.SortDirection);

export const UserOperationTypeSchema: z.ZodType<types.UserOperationType, types.UserOperationType> = z.enum(types.UserOperationType);

export const UserSessionOperationActionSchema: z.ZodType<types.UserSessionOperationAction, types.UserSessionOperationAction> = z.enum(types.UserSessionOperationAction);

export function ApplicationArchiveInputSchema(): z.ZodType<types.ApplicationArchiveInput> {
  return z.object({
    applicationId: z.string(),
    organizationId: z.string()
  })
}

export function ApplicationAuthBrandingInputSchema(): z.ZodType<types.ApplicationAuthBrandingInput> {
  return z.object({
    backgroundColor: ApplicationAuthBackgroundColorSchema.nullish(),
    displayName: z.string().nullish(),
    headline: z.string().nullish(),
    logoUrl: z.string().nullish(),
    primaryColor: ApplicationAuthPrimaryColorSchema.nullish()
  })
}

export function ApplicationAuthEmailDeliveryInputSchema(): z.ZodType<types.ApplicationAuthEmailDeliveryInput> {
  return z.object({
    emailOtpSignInTemplateId: z.string(),
    emailVerificationTemplateId: z.string(),
    passwordResetTemplateId: z.string(),
    senderIdentity: z.string(),
    transportProfile: z.string()
  })
}

export function ApplicationAuthMethodUpdateInputSchema(): z.ZodType<types.ApplicationAuthMethodUpdateInput> {
  return z.object({
    enabledCapabilities: z.array(ApplicationAuthMethodCapabilitySchema),
    methodId: z.string()
  })
}

export function ApplicationAuthProviderConfigureInputSchema(): z.ZodType<types.ApplicationAuthProviderConfigureInput> {
  return z.object({
    clientId: z.string(),
    clientSecret: z.string(),
    provider: ApplicationAuthProviderNameSchema,
    scopes: z.array(z.string())
  })
}

export function ApplicationAuthProviderCredentialsDeleteInputSchema(): z.ZodType<types.ApplicationAuthProviderCredentialsDeleteInput> {
  return z.object({
    provider: ApplicationAuthProviderNameSchema
  })
}

export function ApplicationAuthProviderCredentialsRotateInputSchema(): z.ZodType<types.ApplicationAuthProviderCredentialsRotateInput> {
  return z.object({
    clientId: z.string(),
    clientSecret: z.string(),
    provider: ApplicationAuthProviderNameSchema
  })
}

export function ApplicationAuthProviderOperationInputSchema(): z.ZodType<types.ApplicationAuthProviderOperationInput> {
  return z.object({
    action: ApplicationAuthProviderOperationActionSchema,
    configure: z.lazy(() => ApplicationAuthProviderConfigureInputSchema().nullish()),
    deleteCredentials: z.lazy(() => ApplicationAuthProviderCredentialsDeleteInputSchema().nullish()),
    rotateCredentials: z.lazy(() => ApplicationAuthProviderCredentialsRotateInputSchema().nullish()),
    update: z.lazy(() => ApplicationAuthProviderUpdateInputSchema().nullish())
  })
}

export function ApplicationAuthProviderUpdateInputSchema(): z.ZodType<types.ApplicationAuthProviderUpdateInput> {
  return z.object({
    enabled: z.boolean().nullish(),
    provider: ApplicationAuthProviderNameSchema,
    scopes: z.array(z.string()).nullish()
  })
}

export function ApplicationAuthProviderValidateInputSchema(): z.ZodType<types.ApplicationAuthProviderValidateInput> {
  return z.object({
    provider: ApplicationAuthProviderNameSchema
  })
}

export function ApplicationAuthRealmEnabledSetInputSchema(): z.ZodType<types.ApplicationAuthRealmEnabledSetInput> {
  return z.object({
    enabled: z.boolean()
  })
}

export function ApplicationAuthUpdateInputSchema(): z.ZodType<types.ApplicationAuthUpdateInput> {
  return z.object({
    accessTokenTtlSeconds: z.number().nullish(),
    branding: z.lazy(() => ApplicationAuthBrandingInputSchema().nullish()),
    defaultLocale: LocaleCodeSchema.nullish(),
    emailDelivery: z.lazy(() => ApplicationAuthEmailDeliveryInputSchema().nullish()),
    emailVerificationRequired: z.boolean().nullish(),
    idTokenTtlSeconds: z.number().nullish(),
    refreshTokenTtlSeconds: z.number().nullish(),
    registrationMode: ApplicationRegistrationModeSchema.nullish(),
    sessionTtlSeconds: z.number().nullish(),
    trustedOrigins: z.array(z.string()).nullish()
  })
}

export function ApplicationCreateInputSchema(): z.ZodType<types.ApplicationCreateInput> {
  return z.object({
    description: z.string().nullish(),
    displayName: z.string(),
    name: z.string(),
    organizationId: z.string()
  })
}

export function ApplicationFieldsInputSchema(): z.ZodType<types.ApplicationFieldsInput> {
  return z.object({
    description: z.string().nullish(),
    displayName: z.string().nullish(),
    name: z.string().nullish()
  })
}

export function ApplicationLifecycleOperationInputSchema(): z.ZodType<types.ApplicationLifecycleOperationInput> {
  return z.object({
    action: ApplicationLifecycleActionSchema
  })
}

export function ApplicationOAuthClientCreateInputSchema(): z.ZodType<types.ApplicationOAuthClientCreateInput> {
  return z.object({
    clientType: ApplicationOAuthClientTypeSchema,
    enableEndSession: z.boolean().nullish(),
    environment: ApplicationOAuthClientEnvironmentSchema,
    name: z.string(),
    postLogoutRedirectUris: z.array(z.string()).nullish(),
    redirectUris: z.array(z.string()),
    skipConsent: z.boolean().nullish()
  })
}

export function ApplicationOAuthClientEnabledSetInputSchema(): z.ZodType<types.ApplicationOAuthClientEnabledSetInput> {
  return z.object({
    enabled: z.boolean()
  })
}

export function ApplicationOAuthClientOperationInputSchema(): z.ZodType<types.ApplicationOAuthClientOperationInput> {
  return z.object({
    action: ApplicationOAuthClientOperationActionSchema,
    clientId: z.string().nullish(),
    create: z.lazy(() => ApplicationOAuthClientCreateInputSchema().nullish()),
    enabled: z.boolean().nullish(),
    skipConsent: z.boolean().nullish(),
    update: z.lazy(() => ApplicationOAuthClientUpdateInputSchema().nullish())
  })
}

export function ApplicationOAuthClientOrderByInputSchema(): z.ZodType<types.ApplicationOAuthClientOrderByInput> {
  return z.object({
    direction: SortDirectionSchema,
    field: ApplicationOAuthClientOrderFieldSchema
  })
}

export function ApplicationOAuthClientSkipConsentSetInputSchema(): z.ZodType<types.ApplicationOAuthClientSkipConsentSetInput> {
  return z.object({
    skipConsent: z.boolean()
  })
}

export function ApplicationOAuthClientUpdateInputSchema(): z.ZodType<types.ApplicationOAuthClientUpdateInput> {
  return z.object({
    enableEndSession: z.boolean().nullish(),
    environment: ApplicationOAuthClientEnvironmentSchema.nullish(),
    name: z.string().nullish(),
    postLogoutRedirectUris: z.array(z.string()).nullish(),
    redirectUris: z.array(z.string()).nullish()
  })
}

export function ApplicationOAuthClientWhereInputSchema(): z.ZodType<types.ApplicationOAuthClientWhereInput> {
  return z.object({
    archived: z.boolean().nullish(),
    clientType: z.array(ApplicationOAuthClientTypeSchema).nullish(),
    disabled: z.boolean().nullish(),
    environment: z.array(ApplicationOAuthClientEnvironmentSchema).nullish(),
    search: z.string().nullish()
  })
}

export function ApplicationOrderByInputSchema(): z.ZodType<types.ApplicationOrderByInput> {
  return z.object({
    direction: SortDirectionSchema,
    field: ApplicationOrderFieldSchema
  })
}

export function ApplicationUpdateInputSchema(): z.ZodType<types.ApplicationUpdateInput> {
  return z.object({
    authentication: z.lazy(() => ApplicationAuthUpdateInputSchema().nullish()),
    authenticationMethods: z.array(z.lazy(() => ApplicationAuthMethodUpdateInputSchema())).nullish(),
    authenticationProviders: z.array(z.lazy(() => ApplicationAuthProviderOperationInputSchema())).nullish(),
    authenticationRealmEnabled: z.boolean().nullish(),
    fields: z.lazy(() => ApplicationFieldsInputSchema().nullish()),
    lifecycle: z.lazy(() => ApplicationLifecycleOperationInputSchema().nullish()),
    oauthClients: z.array(z.lazy(() => ApplicationOAuthClientOperationInputSchema())).nullish(),
    users: z.array(z.lazy(() => ApplicationUserOperationInputSchema())).nullish()
  })
}

export function ApplicationUserAccountUnlinkInputSchema(): z.ZodType<types.ApplicationUserAccountUnlinkInput> {
  return z.object({
    accountId: z.string(),
    userId: z.string()
  })
}

export function ApplicationUserOperationInputSchema(): z.ZodType<types.ApplicationUserOperationInput> {
  return z.object({
    accountId: z.string().nullish(),
    action: ApplicationUserOperationActionSchema,
    userId: z.string()
  })
}

export function ApplicationUserOrderByInputSchema(): z.ZodType<types.ApplicationUserOrderByInput> {
  return z.object({
    direction: SortDirectionSchema,
    field: ApplicationUserOrderFieldSchema
  })
}

export function ApplicationUserSessionsRevokeAllInputSchema(): z.ZodType<types.ApplicationUserSessionsRevokeAllInput> {
  return z.object({
    userId: z.string()
  })
}

export function ApplicationUserStatusSetInputSchema(): z.ZodType<types.ApplicationUserStatusSetInput> {
  return z.object({
    userId: z.string()
  })
}

export function ApplicationUserWhereInputSchema(): z.ZodType<types.ApplicationUserWhereInput> {
  return z.object({
    emailVerified: z.boolean().nullish(),
    search: z.string().nullish(),
    status: z.array(ApplicationUserStatusSchema).nullish()
  })
}

export function ApplicationWhereInputSchema(): z.ZodType<types.ApplicationWhereInput> {
  return z.object({
    search: z.string().nullish(),
    status: z.array(ApplicationLifecycleStatusSchema).nullish()
  })
}

export function AuthorizeInputSchema(): z.ZodType<types.AuthorizeInput> {
  return z.object({
    action: z.string(),
    domain: z.string(),
    organizationId: z.string(),
    resource: z.string()
  })
}

export function DateTimeFilterSchema(): z.ZodType<types.DateTimeFilter> {
  return z.object({
    _eq: z.string().nullish(),
    _gt: z.string().nullish(),
    _gte: z.string().nullish(),
    _is: z.boolean().nullish(),
    _isNot: z.boolean().nullish(),
    _lt: z.string().nullish(),
    _lte: z.string().nullish(),
    _neq: z.string().nullish()
  })
}

export function IdFilterSchema(): z.ZodType<types.IdFilter> {
  return z.object({
    _eq: z.string().nullish(),
    _in: z.array(z.string()).nullish(),
    _is: z.boolean().nullish(),
    _isNot: z.boolean().nullish(),
    _neq: z.string().nullish(),
    _notIn: z.array(z.string()).nullish()
  })
}

export function MemberAccessRemoveInputSchema(): z.ZodType<types.MemberAccessRemoveInput> {
  return z.object({
    domain: z.string(),
    userId: z.string()
  })
}

export function MemberInviteInputSchema(): z.ZodType<types.MemberInviteInput> {
  return z.object({
    email: z.string().email(),
    roles: z.array(z.lazy(() => RoleAssignmentSchema()))
  })
}

export function MemberRemoveInputSchema(): z.ZodType<types.MemberRemoveInput> {
  return z.object({
    userId: z.string()
  })
}

export function MemberRoleChangeInputSchema(): z.ZodType<types.MemberRoleChangeInput> {
  return z.object({
    domain: z.string(),
    role: z.string(),
    userId: z.string()
  })
}

export function OrganizationCreateInputSchema(): z.ZodType<types.OrganizationCreateInput> {
  return z.object({
    displayName: z.string(),
    name: z.string()
  })
}

export function OrganizationFieldsInputSchema(): z.ZodType<types.OrganizationFieldsInput> {
  return z.object({
    displayName: z.string().nullish(),
    logoId: z.string().nullish(),
    name: z.string().nullish()
  })
}

export function OrganizationMemberOperationInputSchema(): z.ZodType<types.OrganizationMemberOperationInput> {
  return z.object({
    action: OrganizationMemberOperationActionSchema,
    changeRole: z.lazy(() => MemberRoleChangeInputSchema().nullish()),
    invite: z.lazy(() => MemberInviteInputSchema().nullish()),
    remove: z.lazy(() => MemberRemoveInputSchema().nullish()),
    removeAccess: z.lazy(() => MemberAccessRemoveInputSchema().nullish())
  })
}

export function OrganizationOrderByInputSchema(): z.ZodType<types.OrganizationOrderByInput> {
  return z.object({
    direction: SortDirectionSchema,
    field: OrganizationOrderFieldSchema
  })
}

export function OrganizationOwnershipOperationInputSchema(): z.ZodType<types.OrganizationOwnershipOperationInput> {
  return z.object({
    newOwnerId: z.string()
  })
}

export function OrganizationUpdateInputSchema(): z.ZodType<types.OrganizationUpdateInput> {
  return z.object({
    fields: z.lazy(() => OrganizationFieldsInputSchema().nullish()),
    members: z.array(z.lazy(() => OrganizationMemberOperationInputSchema())).nullish(),
    ownership: z.lazy(() => OrganizationOwnershipOperationInputSchema().nullish())
  })
}

export function OrganizationWhereInputSchema(): z.ZodType<types.OrganizationWhereInput> {
  return z.object({
    _and: z.array(z.lazy(() => OrganizationWhereInputSchema())).nullish(),
    _not: z.lazy(() => OrganizationWhereInputSchema().nullish()),
    _or: z.array(z.lazy(() => OrganizationWhereInputSchema())).nullish(),
    createdAt: z.lazy(() => DateTimeFilterSchema().nullish()),
    displayName: z.lazy(() => StringFilterSchema().nullish()),
    id: z.lazy(() => IdFilterSchema().nullish()),
    name: z.lazy(() => StringFilterSchema().nullish()),
    updatedAt: z.lazy(() => DateTimeFilterSchema().nullish())
  })
}

export function OwnershipTransferInputSchema(): z.ZodType<types.OwnershipTransferInput> {
  return z.object({
    newOwnerId: z.string()
  })
}

export function RoleAssignmentSchema(): z.ZodType<types.RoleAssignment> {
  return z.object({
    domain: z.string(),
    role: z.string()
  })
}

export function RoleCreateInputSchema(): z.ZodType<types.RoleCreateInput> {
  return z.object({
    description: z.string().nullish(),
    displayName: z.string(),
    domain: z.string(),
    name: z.string(),
    organizationId: z.string(),
    permissions: z.array(z.lazy(() => RolePermissionInputSchema()))
  })
}

export function RolePermissionInputSchema(): z.ZodType<types.RolePermissionInput> {
  return z.object({
    action: ActionSchema,
    resource: z.string()
  })
}

export function RoleUpdateInputSchema(): z.ZodType<types.RoleUpdateInput> {
  return z.object({
    description: z.string().nullish(),
    displayName: z.string().nullish(),
    permissions: z.array(z.lazy(() => RolePermissionInputSchema())).nullish()
  })
}

export function SessionRevokeInputSchema(): z.ZodType<types.SessionRevokeInput> {
  return z.object({
    sessionId: z.string()
  })
}

export function StringFilterSchema(): z.ZodType<types.StringFilter> {
  return z.object({
    _contains: z.string().nullish(),
    _containsi: z.string().nullish(),
    _eq: z.string().nullish(),
    _in: z.array(z.string()).nullish(),
    _is: z.boolean().nullish(),
    _isNot: z.boolean().nullish(),
    _neq: z.string().nullish(),
    _notIn: z.array(z.string()).nullish(),
    _startsWith: z.string().nullish(),
    _startsWithi: z.string().nullish()
  })
}

export function UserSessionOperationInputSchema(): z.ZodType<types.UserSessionOperationInput> {
  return z.object({
    action: UserSessionOperationActionSchema,
    sessionId: z.string().nullish()
  })
}

export function UserSignInInputSchema(): z.ZodType<types.UserSignInInput> {
  return z.object({
    email: z.string().email(),
    password: z.string()
  })
}

export function UserSignOutInputSchema(): z.ZodType<types.UserSignOutInput> {
  return z.object({
    allSessions: z.boolean().nullish()
  })
}

export function UserSignUpInputSchema(): z.ZodType<types.UserSignUpInput> {
  return z.object({
    email: z.string().email(),
    password: z.string()
  })
}

export function UserTokenRefreshInputSchema(): z.ZodType<types.UserTokenRefreshInput> {
  return z.object({
    refreshToken: z.string()
  })
}

export function UserUpdateEmailInputSchema(): z.ZodType<types.UserUpdateEmailInput> {
  return z.object({
    currentPassword: z.string(),
    newEmail: z.string().email()
  })
}

export function UserUpdateInputSchema(): z.ZodType<types.UserUpdateInput> {
  return z.object({
    email: z.lazy(() => UserUpdateEmailInputSchema().nullish()),
    password: z.lazy(() => UserUpdatePasswordInputSchema().nullish()),
    profile: z.lazy(() => UserUpdateProfileInputSchema().nullish()),
    sessions: z.array(z.lazy(() => UserSessionOperationInputSchema())).nullish()
  })
}

export function UserUpdatePasswordInputSchema(): z.ZodType<types.UserUpdatePasswordInput> {
  return z.object({
    currentPassword: z.string(),
    newPassword: z.string()
  })
}

export function UserUpdateProfileInputSchema(): z.ZodType<types.UserUpdateProfileInput> {
  return z.object({
    avatarId: z.string().nullish(),
    firstName: z.string().nullish(),
    lastName: z.string().nullish(),
    locale: LocaleCodeSchema.nullish()
  })
}
