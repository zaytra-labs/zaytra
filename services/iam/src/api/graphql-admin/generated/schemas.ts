import * as temporal from '@zaytra/drizzle-query'
import * as z from 'zod'
import * as types from './types.js'


type definedNonNullAny = {};

export const isDefinedNonNullAny = (v: any): v is definedNonNullAny => v !== undefined && v !== null;

export const definedNonNullAnySchema = z.any().refine((v) => isDefinedNonNullAny(v));

export const ActionSchema: z.ZodType<types.Action, types.Action> = z.enum(types.Action);

export const ApplicationAuthMethodCapabilitySchema: z.ZodType<types.ApplicationAuthMethodCapability, types.ApplicationAuthMethodCapability> = z.enum(types.ApplicationAuthMethodCapability);

export const ApplicationAuthProviderNameSchema: z.ZodType<types.ApplicationAuthProviderName, types.ApplicationAuthProviderName> = z.enum(types.ApplicationAuthProviderName);

export const ApplicationAuthProviderOperationActionSchema: z.ZodType<types.ApplicationAuthProviderOperationAction, types.ApplicationAuthProviderOperationAction> = z.enum(types.ApplicationAuthProviderOperationAction);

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

export const OrganizationRoleOperationActionSchema: z.ZodType<types.OrganizationRoleOperationAction, types.OrganizationRoleOperationAction> = z.enum(types.OrganizationRoleOperationAction);

export const ProjectStatusSchema: z.ZodType<types.ProjectStatus, types.ProjectStatus> = z.enum(types.ProjectStatus);

export const ProjectUpdateOperationTypeSchema: z.ZodType<types.ProjectUpdateOperationType, types.ProjectUpdateOperationType> = z.enum(types.ProjectUpdateOperationType);

export const ResourceManagementModeSchema: z.ZodType<types.ResourceManagementMode, types.ResourceManagementMode> = z.enum(types.ResourceManagementMode);

export const SortDirectionSchema: z.ZodType<types.SortDirection, types.SortDirection> = z.enum(types.SortDirection);

export const UserOperationTypeSchema: z.ZodType<types.UserOperationType, types.UserOperationType> = z.enum(types.UserOperationType);

export function ApplicationArchiveInputSchema(): z.ZodType<types.ApplicationArchiveInput> {
  return z.object({
    applicationId: z.string(),
    organizationId: z.string()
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

export function ApplicationAuthRealmEnabledSetInputSchema(): z.ZodType<types.ApplicationAuthRealmEnabledSetInput> {
  return z.object({
    enabled: z.boolean()
  })
}

export function ApplicationAuthUpdateInputSchema(): z.ZodType<types.ApplicationAuthUpdateInput> {
  return z.object({
    accessTokenTtlSeconds: z.number().nullish(),
    defaultLocale: LocaleCodeSchema.nullish(),
    emailDelivery: z.lazy(() => ApplicationAuthEmailDeliveryInputSchema().nullish()),
    emailVerificationRequired: z.boolean().nullish(),
    idTokenTtlSeconds: z.number().nullish(),
    redirectUris: z.array(z.string()).nullish(),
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

export function ApplicationOAuthClientEnabledSetInputSchema(): z.ZodType<types.ApplicationOAuthClientEnabledSetInput> {
  return z.object({
    enabled: z.boolean()
  })
}

export function ApplicationOAuthClientOperationInputSchema(): z.ZodType<types.ApplicationOAuthClientOperationInput> {
  return z.object({
    action: ApplicationOAuthClientOperationActionSchema,
    clientId: z.string().nullish(),
    enabled: z.boolean().nullish(),
    update: z.lazy(() => ApplicationOAuthClientUpdateInputSchema().nullish())
  })
}

export function ApplicationOAuthClientOrderByInputSchema(): z.ZodType<types.ApplicationOAuthClientOrderByInput> {
  return z.object({
    direction: SortDirectionSchema,
    field: ApplicationOAuthClientOrderFieldSchema
  })
}

export function ApplicationOAuthClientUpdateInputSchema(): z.ZodType<types.ApplicationOAuthClientUpdateInput> {
  return z.object({
    environment: ApplicationOAuthClientEnvironmentSchema.nullish(),
    name: z.string().nullish(),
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
    _eq: temporal.instantSchema.nullish(),
    _gt: temporal.instantSchema.nullish(),
    _gte: temporal.instantSchema.nullish(),
    _is: z.boolean().nullish(),
    _isNot: z.boolean().nullish(),
    _lt: temporal.instantSchema.nullish(),
    _lte: temporal.instantSchema.nullish(),
    _neq: temporal.instantSchema.nullish()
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

export function MemberAccessGrantInputSchema(): z.ZodType<types.MemberAccessGrantInput> {
  return z.object({
    domain: z.string(),
    role: z.string(),
    userId: z.string()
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
    commandKey: z.string().nullish(),
    displayName: z.string(),
    invitationId: z.string().nullish(),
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

export function OrganizationLookupInputSchema(): z.ZodType<types.OrganizationLookupInput> {
  return z.object({
    id: z.string().nullish(),
    name: z.string().nullish()
  })
}

export function OrganizationMemberOperationInputSchema(): z.ZodType<types.OrganizationMemberOperationInput> {
  return z.object({
    action: OrganizationMemberOperationActionSchema,
    changeRole: z.lazy(() => MemberRoleChangeInputSchema().nullish()),
    grantAccess: z.lazy(() => MemberAccessGrantInputSchema().nullish()),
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
    commandKey: z.string(),
    proposalId: z.string()
  })
}

export function OrganizationRoleDeleteInputSchema(): z.ZodType<types.OrganizationRoleDeleteInput> {
  return z.object({
    roleId: z.string()
  })
}

export function OrganizationRoleOperationInputSchema(): z.ZodType<types.OrganizationRoleOperationInput> {
  return z.object({
    action: OrganizationRoleOperationActionSchema,
    create: z.lazy(() => RoleCreateInputSchema().nullish()),
    delete: z.lazy(() => OrganizationRoleDeleteInputSchema().nullish()),
    update: z.lazy(() => OrganizationRoleUpdateInputSchema().nullish())
  })
}

export function OrganizationRoleUpdateInputSchema(): z.ZodType<types.OrganizationRoleUpdateInput> {
  return z.object({
    operations: z.lazy(() => RoleUpdateInputSchema()),
    roleId: z.string()
  })
}

export function OrganizationUpdateInputSchema(): z.ZodType<types.OrganizationUpdateInput> {
  return z.object({
    fields: z.lazy(() => OrganizationFieldsInputSchema().nullish()),
    members: z.array(z.lazy(() => OrganizationMemberOperationInputSchema())).nullish(),
    ownership: z.lazy(() => OrganizationOwnershipOperationInputSchema().nullish()),
    roles: z.array(z.lazy(() => OrganizationRoleOperationInputSchema())).nullish()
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

export function ProjectCreateInputSchema(): z.ZodType<types.ProjectCreateInput> {
  return z.object({
    displayName: z.string(),
    name: z.string(),
    organizationId: z.string(),
    status: ProjectStatusSchema.nullish()
  })
}

export function ProjectIdentityInputSchema(): z.ZodType<types.ProjectIdentityInput> {
  return z.object({
    displayName: z.string(),
    name: z.string()
  })
}

export function ProjectUpdateInputSchema(): z.ZodType<types.ProjectUpdateInput> {
  return z.object({
    identity: z.lazy(() => ProjectIdentityInputSchema())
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

export function StringFilterSchema(): z.ZodType<types.StringFilter> {
  return z.object({
    _contains: z.string().nullish(),
    _containsi: z.string().nullish(),
    _endsWith: z.string().nullish(),
    _endsWithi: z.string().nullish(),
    _eq: z.string().nullish(),
    _in: z.array(z.string()).nullish(),
    _is: z.boolean().nullish(),
    _isNot: z.boolean().nullish(),
    _neq: z.string().nullish(),
    _notContains: z.string().nullish(),
    _notContainsi: z.string().nullish(),
    _notIn: z.array(z.string()).nullish(),
    _startsWith: z.string().nullish(),
    _startsWithi: z.string().nullish()
  })
}

export function UserUpdateInputSchema(): z.ZodType<types.UserUpdateInput> {
  return z.object({
    profile: z.lazy(() => UserUpdateProfileInputSchema())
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
