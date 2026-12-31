import { LocaleCode } from '@zaytra/reference-data';
import type { GraphQLResolveInfo, GraphQLScalarType, GraphQLScalarTypeConfig } from 'graphql';
import type { ServiceContext } from '../../../context/types.js';
export type Maybe<T> = T | null;
export type InputMaybe<T> = Maybe<T>;
export type Exact<T extends { [key: string]: unknown }> = { [K in keyof T]: T[K] };
export type MakeOptional<T, K extends keyof T> = Omit<T, K> & { [SubKey in K]?: Maybe<T[SubKey]> };
export type MakeMaybe<T, K extends keyof T> = Omit<T, K> & { [SubKey in K]: Maybe<T[SubKey]> };
export type MakeEmpty<T extends { [key: string]: unknown }, K extends keyof T> = { [_ in K]?: never };
export type Incremental<T> = T | { [P in keyof T]?: P extends ' $fragmentName' | '__typename' ? T[P] : never };
export type RequireFields<T, K extends keyof T> = Omit<T, K> & { [P in K]-?: NonNullable<T[P]> };
export type EnumResolverSignature<T, AllowedValues = any> = { [key in keyof T]?: AllowedValues };
/** All built-in and custom scalars, mapped to their actual values */
export type Scalars = {
  ID: { input: string; output: string; }
  String: { input: string; output: string; }
  Boolean: { input: boolean; output: boolean; }
  Int: { input: number; output: number; }
  Float: { input: number; output: number; }
  /** Stable identifier of a catalog-owned authentication method. */
  ApplicationAuthMethodId: { input: string; output: string; }
  /** An arbitrary-size integer serialized as a decimal string. */
  BigInt: { input: string; output: string; }
  /** A Gregorian calendar date (YYYY-MM-DD) without a time zone. */
  CalendarDate: { input: string; output: string; }
  /** An instant with an explicit UTC offset. Results are UTC strings with six fractional digits. */
  DateTime: { input: string; output: string; }
  /** An arbitrary-precision signed decimal serialized as a string. */
  Decimal: { input: string; output: string; }
  /** A syntactically valid email address. */
  Email: { input: string; output: string; }
  /** A JSON-serializable value with secrets excluded. */
  JSON: { input: Record<string, unknown>; output: Record<string, unknown>; }
  /** A civil date and time with no offset. Results have six fractional digits. */
  LocalDateTime: { input: string; output: string; }
  /** An absolute RFC 3986 or RFC 3987 URL string. */
  URL: { input: string; output: string; }
  _FieldSet: { input: string; output: string; }
};

/**
 * Action level for permissions.
 * Hierarchy: read < write < admin
 * - admin includes write and read
 * - write includes read
 */
export enum Action {
  Admin = 'admin',
  Read = 'read',
  Write = 'write'
}

/** An organization-owned application authentication realm. */
export type Application = Node & {
  __typename?: 'Application';
  /** Timestamp when the application was archived. */
  archivedAt: Maybe<Scalars['DateTime']['output']>;
  /** Authentication configuration for this application. */
  auth: ApplicationAuthConfiguration;
  /** Timestamp when the application was created. */
  createdAt: Scalars['DateTime']['output'];
  /** Optional application description. */
  description: Maybe<Scalars['String']['output']>;
  /** Human-readable application name. */
  displayName: Scalars['String']['output'];
  /** Globally unique application identifier. */
  id: Scalars['ID']['output'];
  /** Read-only resource lifecycle management metadata. */
  management: ResourceManagement;
  /** URL-friendly application name. */
  name: Scalars['String']['output'];
  /** Find an OAuth client by its public client identifier. */
  oauthClient: Maybe<ApplicationOAuthClient>;
  /** OAuth clients registered for this application. */
  oauthClients: ApplicationOAuthClientConnection;
  /** Organization that owns the application. */
  organization: Organization;
  /** Identifier of the organization that owns the application. */
  organizationId: Scalars['ID']['output'];
  /** Immutable OAuth resource audience assigned by IAM. */
  resource: Scalars['String']['output'];
  /** Internal aggregate revision. */
  revision: Scalars['Int']['output'];
  /** Current application lifecycle status. */
  status: ApplicationLifecycleStatus;
  /** Timestamp when the application was last updated. */
  updatedAt: Scalars['DateTime']['output'];
  /** Find a user within this application realm. */
  user: Maybe<ApplicationUser>;
  /** Users registered within this application realm. */
  users: ApplicationUserConnection;
};


/** An organization-owned application authentication realm. */
export type ApplicationOauthClientArgs = {
  clientId: Scalars['String']['input'];
};


/** An organization-owned application authentication realm. */
export type ApplicationOauthClientsArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  before?: InputMaybe<Scalars['String']['input']>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
  orderBy?: InputMaybe<Array<ApplicationOAuthClientOrderByInput>>;
  where?: InputMaybe<ApplicationOAuthClientWhereInput>;
};


/** An organization-owned application authentication realm. */
export type ApplicationUserArgs = {
  id: Scalars['ID']['input'];
};


/** An organization-owned application authentication realm. */
export type ApplicationUsersArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  before?: InputMaybe<Scalars['String']['input']>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
  orderBy?: InputMaybe<Array<ApplicationUserOrderByInput>>;
  where?: InputMaybe<ApplicationUserWhereInput>;
};

/** Input for archiving an application. */
export type ApplicationArchiveInput = {
  /** Application to archive. */
  applicationId: Scalars['ID']['input'];
  /** Organization that owns the application. */
  organizationId: Scalars['ID']['input'];
};

/** Result of archiving an application. */
export type ApplicationArchivePayload = {
  __typename?: 'ApplicationArchivePayload';
  application: Maybe<Application>;
  userErrors: Array<GenericUserError>;
};

/** Administrative authentication configuration of an application realm. */
export type ApplicationAuthConfiguration = {
  __typename?: 'ApplicationAuthConfiguration';
  /** Access token lifetime in seconds. */
  accessTokenTtlSeconds: Scalars['Int']['output'];
  /** Application that owns this configuration. */
  applicationId: Scalars['ID']['output'];
  /** Find an authentication method by its catalog identifier. */
  authMethod: ApplicationAuthMethod;
  /** Authentication methods supported by the realm. */
  authMethods: Array<ApplicationAuthMethod>;
  /** Timestamp when the configuration was created. */
  createdAt: Scalars['DateTime']['output'];
  /** Default locale for authentication messages. */
  defaultLocale: LocaleCode;
  /** Email delivery configuration without credential values. */
  emailDelivery: ApplicationAuthEmailDeliveryConfiguration;
  /** Whether a verified email is required by the realm. */
  emailVerificationRequired: Scalars['Boolean']['output'];
  /** ID token lifetime in seconds. */
  idTokenTtlSeconds: Scalars['Int']['output'];
  /** Headless OAuth endpoint URLs. */
  protocolUrls: ApplicationAuthProtocolUrls;
  /** Find a social provider by its catalog name. */
  provider: ApplicationAuthProvider;
  /** Social providers supported by the realm. */
  providers: Array<ApplicationAuthProvider>;
  /** Whether the application realm accepts authentication traffic. */
  realmEnabled: Scalars['Boolean']['output'];
  /** Refresh token lifetime in seconds. */
  refreshTokenTtlSeconds: Scalars['Int']['output'];
  /** Registration policy for new application users. */
  registrationMode: ApplicationRegistrationMode;
  /** Internal configuration revision. */
  revision: Scalars['Int']['output'];
  /** Application session lifetime in seconds. */
  sessionTtlSeconds: Scalars['Int']['output'];
  /** Locales supported by the application realm. */
  supportedLocales: Array<LocaleCode>;
  /** Origins trusted by the application realm. */
  trustedOrigins: Array<ApplicationAuthTrustedOrigin>;
  /** Timestamp when the configuration was last updated. */
  updatedAt: Scalars['DateTime']['output'];
};


/** Administrative authentication configuration of an application realm. */
export type ApplicationAuthConfigurationAuthMethodArgs = {
  id: Scalars['ApplicationAuthMethodId']['input'];
};


/** Administrative authentication configuration of an application realm. */
export type ApplicationAuthConfigurationProviderArgs = {
  name: ApplicationAuthProviderName;
};

/** Non-secret email delivery configuration for an application realm. */
export type ApplicationAuthEmailDeliveryConfiguration = {
  __typename?: 'ApplicationAuthEmailDeliveryConfiguration';
  configured: Scalars['Boolean']['output'];
  emailOtpSignInTemplateId: Maybe<Scalars['String']['output']>;
  emailVerificationTemplateId: Maybe<Scalars['String']['output']>;
  passwordResetTemplateId: Maybe<Scalars['String']['output']>;
  senderIdentity: Maybe<Scalars['String']['output']>;
  transportProfile: Maybe<Scalars['String']['output']>;
  updatedAt: Maybe<Scalars['DateTime']['output']>;
  updatedBy: Maybe<Scalars['ID']['output']>;
};

/** References to a preconfigured email transport and message templates. */
export type ApplicationAuthEmailDeliveryInput = {
  /** Email sign-in code template. For the `notifications` profile, `iam.auth.login_code`. */
  emailOtpSignInTemplateId: Scalars['String']['input'];
  /** Email verification template. For the `notifications` profile, `iam.auth.email_verification`. */
  emailVerificationTemplateId: Scalars['String']['input'];
  /** Password reset template. For the `notifications` profile, `iam.auth.password_reset`. */
  passwordResetTemplateId: Scalars['String']['input'];
  /**
   * Sender of realm messages. For the `notifications` profile, the ID of the project whose
   * notification settings, templates and providers send email and SMS.
   */
  senderIdentity: Scalars['String']['input'];
  /** Transport profile. The `notifications` profile sends realm messages through Notifications. */
  transportProfile: Scalars['String']['input'];
};

/** Status and enabled capabilities of a catalog-owned authentication method. */
export type ApplicationAuthMethod = {
  __typename?: 'ApplicationAuthMethod';
  availableCapabilities: Array<ApplicationAuthMethodCapability>;
  configured: Scalars['Boolean']['output'];
  enabledCapabilities: Array<ApplicationAuthMethodCapability>;
  id: Scalars['ApplicationAuthMethodId']['output'];
  revision: Scalars['Int']['output'];
  updatedAt: Maybe<Scalars['DateTime']['output']>;
  updatedBy: Maybe<Scalars['ID']['output']>;
};

/** Capability exposed by an authentication method. */
export enum ApplicationAuthMethodCapability {
  PasswordReset = 'PASSWORD_RESET',
  SignIn = 'SIGN_IN',
  SignUp = 'SIGN_UP'
}

/** Result of updating an application authentication method. */
export type ApplicationAuthMethodPayload = {
  __typename?: 'ApplicationAuthMethodPayload';
  authMethod: Maybe<ApplicationAuthMethod>;
  userErrors: Array<GenericUserError>;
};

/** Input for updating enabled capabilities of an authentication method. */
export type ApplicationAuthMethodUpdateInput = {
  enabledCapabilities: Array<ApplicationAuthMethodCapability>;
  methodId: Scalars['ApplicationAuthMethodId']['input'];
};

/** Canonical OAuth 2.1 and OpenID Connect URLs for an application realm. */
export type ApplicationAuthProtocolUrls = {
  __typename?: 'ApplicationAuthProtocolUrls';
  issuer: Scalars['String']['output'];
  jwksUrl: Scalars['String']['output'];
  providerCallbackUrls: Array<ApplicationAuthProviderCallbackUrl>;
  revocationUrl: Scalars['String']['output'];
  tokenUrl: Scalars['String']['output'];
};

/** Non-secret status of a social authentication provider. */
export type ApplicationAuthProvider = {
  __typename?: 'ApplicationAuthProvider';
  applicationId: Scalars['ID']['output'];
  /** Exact callback URL computed by IAM. */
  callbackUrl: Scalars['String']['output'];
  configured: Scalars['Boolean']['output'];
  enabled: Scalars['Boolean']['output'];
  /** Masked client identifier safe for administrative display. */
  maskedClientId: Maybe<Scalars['String']['output']>;
  provider: ApplicationAuthProviderName;
  revision: Scalars['Int']['output'];
  scopes: Array<Scalars['String']['output']>;
  supported: Scalars['Boolean']['output'];
  updatedAt: Maybe<Scalars['DateTime']['output']>;
  updatedBy: Maybe<Scalars['ID']['output']>;
};

/** Computed callback URL for a catalog-owned social provider. */
export type ApplicationAuthProviderCallbackUrl = {
  __typename?: 'ApplicationAuthProviderCallbackUrl';
  provider: ApplicationAuthProviderName;
  url: Scalars['String']['output'];
};

/** Input for configuring credentials and scopes of a social provider. */
export type ApplicationAuthProviderConfigureInput = {
  clientId: Scalars['String']['input'];
  clientSecret: Scalars['String']['input'];
  provider: ApplicationAuthProviderName;
  scopes: Array<Scalars['String']['input']>;
};

/** Input for deleting credentials from a disabled social provider. */
export type ApplicationAuthProviderCredentialsDeleteInput = {
  provider: ApplicationAuthProviderName;
};

/** Input for replacing social provider credentials. */
export type ApplicationAuthProviderCredentialsRotateInput = {
  clientId: Scalars['String']['input'];
  clientSecret: Scalars['String']['input'];
  provider: ApplicationAuthProviderName;
};

/** Social authentication providers supported by the code-owned catalog. */
export enum ApplicationAuthProviderName {
  Facebook = 'FACEBOOK',
  Google = 'GOOGLE'
}

export enum ApplicationAuthProviderOperationAction {
  Configure = 'CONFIGURE',
  DeleteCredentials = 'DELETE_CREDENTIALS',
  RotateCredentials = 'ROTATE_CREDENTIALS',
  Update = 'UPDATE'
}

export type ApplicationAuthProviderOperationInput = {
  action: ApplicationAuthProviderOperationAction;
  configure?: InputMaybe<ApplicationAuthProviderConfigureInput>;
  deleteCredentials?: InputMaybe<ApplicationAuthProviderCredentialsDeleteInput>;
  rotateCredentials?: InputMaybe<ApplicationAuthProviderCredentialsRotateInput>;
  update?: InputMaybe<ApplicationAuthProviderUpdateInput>;
};

/** Result of changing a social provider configuration. */
export type ApplicationAuthProviderPayload = {
  __typename?: 'ApplicationAuthProviderPayload';
  provider: Maybe<ApplicationAuthProvider>;
  userErrors: Array<GenericUserError>;
};

/** Input for updating non-secret social provider settings. */
export type ApplicationAuthProviderUpdateInput = {
  enabled?: InputMaybe<Scalars['Boolean']['input']>;
  provider: ApplicationAuthProviderName;
  scopes?: InputMaybe<Array<Scalars['String']['input']>>;
};

/** Input for enabling or disabling an application realm. */
export type ApplicationAuthRealmEnabledSetInput = {
  enabled: Scalars['Boolean']['input'];
};

/** An exact origin trusted by an application realm. */
export type ApplicationAuthTrustedOrigin = {
  __typename?: 'ApplicationAuthTrustedOrigin';
  createdAt: Scalars['DateTime']['output'];
  origin: Scalars['String']['output'];
};

/** Input for updating application authentication policy and presentation. */
export type ApplicationAuthUpdateInput = {
  accessTokenTtlSeconds?: InputMaybe<Scalars['Int']['input']>;
  defaultLocale?: InputMaybe<LocaleCode>;
  emailDelivery?: InputMaybe<ApplicationAuthEmailDeliveryInput>;
  emailVerificationRequired?: InputMaybe<Scalars['Boolean']['input']>;
  idTokenTtlSeconds?: InputMaybe<Scalars['Int']['input']>;
  /** Initial callback URLs for provisioning the confidential web client. */
  redirectUris?: InputMaybe<Array<Scalars['String']['input']>>;
  refreshTokenTtlSeconds?: InputMaybe<Scalars['Int']['input']>;
  registrationMode?: InputMaybe<ApplicationRegistrationMode>;
  sessionTtlSeconds?: InputMaybe<Scalars['Int']['input']>;
  trustedOrigins?: InputMaybe<Array<Scalars['String']['input']>>;
};

/** Result of updating application authentication configuration. */
export type ApplicationAuthUpdatePayload = {
  __typename?: 'ApplicationAuthUpdatePayload';
  configuration: Maybe<ApplicationAuthConfiguration>;
  userErrors: Array<GenericUserError>;
};

/** A paginated connection of applications. */
export type ApplicationConnection = {
  __typename?: 'ApplicationConnection';
  /** Application edges in the current page. */
  edges: Array<ApplicationEdge>;
  /** Information needed to continue pagination. */
  pageInfo: PageInfo;
  /** Total number of applications matching the filter. */
  totalCount: Scalars['Int']['output'];
};

/** Input for creating an application. */
export type ApplicationCreateInput = {
  /** Optional application description. */
  description?: InputMaybe<Scalars['String']['input']>;
  /** Human-readable application name. */
  displayName: Scalars['String']['input'];
  /** URL-friendly application name. */
  name: Scalars['String']['input'];
  /** Organization that will own the application. */
  organizationId: Scalars['ID']['input'];
};

/** Result of creating an application. */
export type ApplicationCreatePayload = {
  __typename?: 'ApplicationCreatePayload';
  application: Maybe<Application>;
  userErrors: Array<GenericUserError>;
};

/** An application and its pagination cursor. */
export type ApplicationEdge = {
  __typename?: 'ApplicationEdge';
  /** Opaque pagination cursor. */
  cursor: Scalars['String']['output'];
  /** Application at the end of the edge. */
  node: Application;
};

export type ApplicationFieldsInput = {
  /** New application description. */
  description?: InputMaybe<Scalars['String']['input']>;
  /** New human-readable application name. */
  displayName?: InputMaybe<Scalars['String']['input']>;
  /** New URL-friendly application name. */
  name?: InputMaybe<Scalars['String']['input']>;
};

export enum ApplicationLifecycleAction {
  Archive = 'ARCHIVE'
}

export type ApplicationLifecycleOperationInput = {
  action: ApplicationLifecycleAction;
};

/** Lifecycle status of an application realm. */
export enum ApplicationLifecycleStatus {
  /** The application is active. */
  Active = 'ACTIVE',
  /** The application is archived and cannot be used for new authentication. */
  Archived = 'ARCHIVED'
}

/** An OAuth 2.1 client registered within an application realm. */
export type ApplicationOAuthClient = Node & {
  __typename?: 'ApplicationOAuthClient';
  applicationId: Scalars['ID']['output'];
  archived: Scalars['Boolean']['output'];
  archivedAt: Maybe<Scalars['DateTime']['output']>;
  /** Public, globally unique OAuth client identifier. */
  clientId: Scalars['String']['output'];
  clientType: ApplicationOAuthClientType;
  createdAt: Scalars['DateTime']['output'];
  createdBy: Scalars['ID']['output'];
  disabled: Scalars['Boolean']['output'];
  environment: ApplicationOAuthClientEnvironment;
  /** Read-only grant types enforced by the protocol policy. */
  grantTypes: Array<Scalars['String']['output']>;
  id: Scalars['ID']['output'];
  name: Scalars['String']['output'];
  organizationId: Scalars['ID']['output'];
  protocolPolicyVersion: Scalars['Int']['output'];
  redirectUris: Array<Scalars['String']['output']>;
  /** Whether Proof Key for Code Exchange is required. */
  requirePkce: Scalars['Boolean']['output'];
  /** Read-only resource audience inherited from the application. */
  resources: Array<Scalars['String']['output']>;
  /** Read-only response types enforced by the protocol policy. */
  responseTypes: Array<Scalars['String']['output']>;
  revision: Scalars['Int']['output'];
  tokenEndpointAuthMethod: ApplicationOAuthTokenEndpointAuthMethod;
  updatedAt: Scalars['DateTime']['output'];
  updatedBy: Scalars['ID']['output'];
};

/** A paginated connection of OAuth clients. */
export type ApplicationOAuthClientConnection = {
  __typename?: 'ApplicationOAuthClientConnection';
  edges: Array<ApplicationOAuthClientEdge>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

/** An OAuth client and its pagination cursor. */
export type ApplicationOAuthClientEdge = {
  __typename?: 'ApplicationOAuthClientEdge';
  cursor: Scalars['String']['output'];
  node: ApplicationOAuthClient;
};

/** Input for enabling or disabling an OAuth client. */
export type ApplicationOAuthClientEnabledSetInput = {
  enabled: Scalars['Boolean']['input'];
};

/** Environment used to enforce redirect URI policy. */
export enum ApplicationOAuthClientEnvironment {
  Development = 'DEVELOPMENT',
  Production = 'PRODUCTION'
}

export enum ApplicationOAuthClientOperationAction {
  RotateSecret = 'ROTATE_SECRET',
  SetEnabled = 'SET_ENABLED',
  Update = 'UPDATE'
}

export type ApplicationOAuthClientOperationInput = {
  action: ApplicationOAuthClientOperationAction;
  clientId?: InputMaybe<Scalars['String']['input']>;
  enabled?: InputMaybe<Scalars['Boolean']['input']>;
  update?: InputMaybe<ApplicationOAuthClientUpdateInput>;
};

/** Ordering configuration for application OAuth clients. */
export type ApplicationOAuthClientOrderByInput = {
  direction: SortDirection;
  field: ApplicationOAuthClientOrderField;
};

/** Fields available for ordering application OAuth clients. */
export enum ApplicationOAuthClientOrderField {
  CreatedAt = 'CREATED_AT',
  Name = 'NAME',
  UpdatedAt = 'UPDATED_AT'
}

/** Result of changing an OAuth client. */
export type ApplicationOAuthClientPayload = {
  __typename?: 'ApplicationOAuthClientPayload';
  client: Maybe<ApplicationOAuthClient>;
  userErrors: Array<GenericUserError>;
};

/** Result of rotating a confidential OAuth client secret. */
export type ApplicationOAuthClientSecretRotatePayload = {
  __typename?: 'ApplicationOAuthClientSecretRotatePayload';
  client: Maybe<ApplicationOAuthClient>;
  /** One-time plaintext replacement secret. */
  clientSecret: Maybe<Scalars['String']['output']>;
  userErrors: Array<GenericUserError>;
};

/** OAuth client confidentiality classification. */
export enum ApplicationOAuthClientType {
  Confidential = 'CONFIDENTIAL'
}

/** Input for updating mutable OAuth client metadata. */
export type ApplicationOAuthClientUpdateInput = {
  environment?: InputMaybe<ApplicationOAuthClientEnvironment>;
  name?: InputMaybe<Scalars['String']['input']>;
  redirectUris?: InputMaybe<Array<Scalars['String']['input']>>;
};

/** Filter conditions for application OAuth clients. */
export type ApplicationOAuthClientWhereInput = {
  archived?: InputMaybe<Scalars['Boolean']['input']>;
  clientType?: InputMaybe<Array<ApplicationOAuthClientType>>;
  disabled?: InputMaybe<Scalars['Boolean']['input']>;
  environment?: InputMaybe<Array<ApplicationOAuthClientEnvironment>>;
  search?: InputMaybe<Scalars['String']['input']>;
};

/** Token endpoint authentication method enforced by IAM. */
export enum ApplicationOAuthTokenEndpointAuthMethod {
  ClientSecretBasic = 'CLIENT_SECRET_BASIC'
}

export type ApplicationOperationResult = {
  __typename?: 'ApplicationOperationResult';
  applied: Scalars['Boolean']['output'];
  authMethod: Maybe<ApplicationAuthMethod>;
  clientSecret: Maybe<Scalars['String']['output']>;
  configuration: Maybe<ApplicationAuthConfiguration>;
  entityId: Maybe<Scalars['ID']['output']>;
  errors: Array<GenericUserError>;
  oauthClient: Maybe<ApplicationOAuthClient>;
  provider: Maybe<ApplicationAuthProvider>;
  revokedSessionCount: Maybe<Scalars['Int']['output']>;
  type: ApplicationOperationType;
  unlinkedAccountId: Maybe<Scalars['ID']['output']>;
  updatedBy: Maybe<Scalars['ID']['output']>;
  user: Maybe<ApplicationUser>;
};

export enum ApplicationOperationType {
  Authentication = 'AUTHENTICATION',
  AuthenticationMethod = 'AUTHENTICATION_METHOD',
  AuthenticationProvider = 'AUTHENTICATION_PROVIDER',
  AuthenticationRealm = 'AUTHENTICATION_REALM',
  Fields = 'FIELDS',
  Lifecycle = 'LIFECYCLE',
  OauthClient = 'OAUTH_CLIENT',
  User = 'USER'
}

/** Ordering configuration for applications. */
export type ApplicationOrderByInput = {
  /** Sort direction. */
  direction: SortDirection;
  /** Field to order by. */
  field: ApplicationOrderField;
};

/** Fields available for ordering applications. */
export enum ApplicationOrderField {
  CreatedAt = 'CREATED_AT',
  DisplayName = 'DISPLAY_NAME',
  Name = 'NAME',
  UpdatedAt = 'UPDATED_AT'
}

/** Registration policy for new application users. */
export enum ApplicationRegistrationMode {
  /** New user registration is disabled. */
  Disabled = 'DISABLED',
  /** New users may register through enabled sign-up methods. */
  Open = 'OPEN'
}

/** Input for updating application metadata. */
export type ApplicationUpdateInput = {
  authentication?: InputMaybe<ApplicationAuthUpdateInput>;
  authenticationMethods?: InputMaybe<Array<ApplicationAuthMethodUpdateInput>>;
  authenticationProviders?: InputMaybe<Array<ApplicationAuthProviderOperationInput>>;
  authenticationRealmEnabled?: InputMaybe<Scalars['Boolean']['input']>;
  fields?: InputMaybe<ApplicationFieldsInput>;
  lifecycle?: InputMaybe<ApplicationLifecycleOperationInput>;
  oauthClients?: InputMaybe<Array<ApplicationOAuthClientOperationInput>>;
  users?: InputMaybe<Array<ApplicationUserOperationInput>>;
};

/** Result of updating application metadata. */
export type ApplicationUpdatePayload = {
  __typename?: 'ApplicationUpdatePayload';
  application: Maybe<Application>;
  operationResults: Array<ApplicationOperationResult>;
  userErrors: Array<GenericUserError>;
};

/** A user scoped to a single application authentication realm. */
export type ApplicationUser = Node & {
  __typename?: 'ApplicationUser';
  applicationId: Scalars['ID']['output'];
  createdAt: Scalars['DateTime']['output'];
  email: Maybe<Scalars['Email']['output']>;
  emailVerified: Scalars['Boolean']['output'];
  firstName: Maybe<Scalars['String']['output']>;
  id: Scalars['ID']['output'];
  imageUrl: Maybe<Scalars['String']['output']>;
  lastName: Maybe<Scalars['String']['output']>;
  /** Linked login accounts without provider credentials or tokens. */
  linkedAccounts: Array<ApplicationUserLinkedAccount>;
  name: Scalars['String']['output'];
  phoneNumber: Maybe<Scalars['String']['output']>;
  phoneNumberVerified: Scalars['Boolean']['output'];
  /** Safe security metadata without credentials or token values. */
  security: ApplicationUserSecurityMetadata;
  status: ApplicationUserStatus;
  updatedAt: Scalars['DateTime']['output'];
};

/** Input for unlinking a login account from an application user. */
export type ApplicationUserAccountUnlinkInput = {
  accountId: Scalars['ID']['input'];
  userId: Scalars['ID']['input'];
};

/** Result of unlinking an application user login account. */
export type ApplicationUserAccountUnlinkPayload = {
  __typename?: 'ApplicationUserAccountUnlinkPayload';
  unlinkedAccountId: Maybe<Scalars['ID']['output']>;
  user: Maybe<ApplicationUser>;
  userErrors: Array<GenericUserError>;
};

/** A paginated connection of application users. */
export type ApplicationUserConnection = {
  __typename?: 'ApplicationUserConnection';
  edges: Array<ApplicationUserEdge>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

/** An application user and its pagination cursor. */
export type ApplicationUserEdge = {
  __typename?: 'ApplicationUserEdge';
  cursor: Scalars['String']['output'];
  node: ApplicationUser;
};

/** A login account linked to an application user. */
export type ApplicationUserLinkedAccount = Node & {
  __typename?: 'ApplicationUserLinkedAccount';
  createdAt: Scalars['DateTime']['output'];
  id: Scalars['ID']['output'];
  /** Whether unlinking this account would remove the user's last login method. */
  isOnlyLoginMethod: Scalars['Boolean']['output'];
  provider: Scalars['String']['output'];
  updatedAt: Scalars['DateTime']['output'];
};

export enum ApplicationUserOperationAction {
  Block = 'BLOCK',
  RevokeSessions = 'REVOKE_SESSIONS',
  Unblock = 'UNBLOCK',
  UnlinkAccount = 'UNLINK_ACCOUNT'
}

export type ApplicationUserOperationInput = {
  accountId?: InputMaybe<Scalars['ID']['input']>;
  action: ApplicationUserOperationAction;
  userId: Scalars['ID']['input'];
};

/** Ordering configuration for application users. */
export type ApplicationUserOrderByInput = {
  direction: SortDirection;
  field: ApplicationUserOrderField;
};

/** Fields available for ordering application users. */
export enum ApplicationUserOrderField {
  CreatedAt = 'CREATED_AT',
  Email = 'EMAIL',
  Name = 'NAME',
  UpdatedAt = 'UPDATED_AT'
}

/** Result of changing an application user's security status. */
export type ApplicationUserPayload = {
  __typename?: 'ApplicationUserPayload';
  user: Maybe<ApplicationUser>;
  userErrors: Array<GenericUserError>;
};

/** Safe aggregate security metadata for an application user. */
export type ApplicationUserSecurityMetadata = {
  __typename?: 'ApplicationUserSecurityMetadata';
  activeSessionCount: Scalars['Int']['output'];
  hasPasswordLogin: Scalars['Boolean']['output'];
  linkedAccountCount: Scalars['Int']['output'];
};

/** Input for revoking every session of an application user. */
export type ApplicationUserSessionsRevokeAllInput = {
  userId: Scalars['ID']['input'];
};

/** Result of revoking every session of an application user. */
export type ApplicationUserSessionsRevokeAllPayload = {
  __typename?: 'ApplicationUserSessionsRevokeAllPayload';
  revokedCount: Scalars['Int']['output'];
  user: Maybe<ApplicationUser>;
  userErrors: Array<GenericUserError>;
};

/** Administrative security status of an application user. */
export enum ApplicationUserStatus {
  Active = 'ACTIVE',
  Blocked = 'BLOCKED'
}

/** Input for blocking or unblocking an application user. */
export type ApplicationUserStatusSetInput = {
  userId: Scalars['ID']['input'];
};

/** Filter conditions for application users. */
export type ApplicationUserWhereInput = {
  emailVerified?: InputMaybe<Scalars['Boolean']['input']>;
  search?: InputMaybe<Scalars['String']['input']>;
  status?: InputMaybe<Array<ApplicationUserStatus>>;
};

/** Filter conditions for applications. */
export type ApplicationWhereInput = {
  /** Search by application name or display name. */
  search?: InputMaybe<Scalars['String']['input']>;
  /** Limit results to the selected lifecycle statuses. */
  status?: InputMaybe<Array<ApplicationLifecycleStatus>>;
};

/** Input for authorize check. */
export type AuthorizeInput = {
  /** Action to check. */
  action: Scalars['String']['input'];
  /** Domain ("org" for organization, or "project:{uuid}"). */
  domain: Scalars['String']['input'];
  /** Organization ID. */
  organizationId: Scalars['ID']['input'];
  /** Resource to check. */
  resource: Scalars['String']['input'];
};

export type AuthorizePayload = {
  __typename?: 'AuthorizePayload';
  /** Whether access is allowed. */
  allowed: Scalars['Boolean']['output'];
  /** Reason for denial (if denied). */
  deniedReason: Maybe<Scalars['String']['output']>;
};

/** Filter operators for DateTime fields. */
export type DateTimeFilter = {
  /** Matches values equal to the supplied value. */
  _eq?: InputMaybe<Scalars['DateTime']['input']>;
  /** Matches values strictly greater than the supplied value. */
  _gt?: InputMaybe<Scalars['DateTime']['input']>;
  /** Matches values greater than or equal to the supplied value. */
  _gte?: InputMaybe<Scalars['DateTime']['input']>;
  /** Tests for null when true and for a non-null value when false. */
  _is?: InputMaybe<Scalars['Boolean']['input']>;
  /** Tests for a non-null value when true and for null when false. */
  _isNot?: InputMaybe<Scalars['Boolean']['input']>;
  /** Matches values strictly less than the supplied value. */
  _lt?: InputMaybe<Scalars['DateTime']['input']>;
  /** Matches values less than or equal to the supplied value. */
  _lte?: InputMaybe<Scalars['DateTime']['input']>;
  /** Matches values different from the supplied value. */
  _neq?: InputMaybe<Scalars['DateTime']['input']>;
};

export type File = {
  __typename?: 'File';
  id: Scalars['ID']['output'];
};

/** A generic user error type for mutation responses. */
export type GenericUserError = UserError & {
  __typename?: 'GenericUserError';
  code: Maybe<Scalars['String']['output']>;
  field: Maybe<Array<Scalars['String']['output']>>;
  message: Scalars['String']['output'];
};

/** Filter operators for ID fields. */
export type IdFilter = {
  /** Matches values equal to the supplied value. */
  _eq?: InputMaybe<Scalars['ID']['input']>;
  /** Matches values equal to any value in the supplied list. */
  _in?: InputMaybe<Array<Scalars['ID']['input']>>;
  /** Tests for null when true and for a non-null value when false. */
  _is?: InputMaybe<Scalars['Boolean']['input']>;
  /** Tests for a non-null value when true and for null when false. */
  _isNot?: InputMaybe<Scalars['Boolean']['input']>;
  /** Matches values different from the supplied value. */
  _neq?: InputMaybe<Scalars['ID']['input']>;
  /** Excludes values equal to any value in the supplied list. */
  _notIn?: InputMaybe<Array<Scalars['ID']['input']>>;
};

export { LocaleCode };

/**
 * Member with role assignment.
 * Used for both org-level (domain = "org") and project-level (domain = "project:uuid").
 */
export type Member = {
  __typename?: 'Member';
  /** When access was granted. */
  grantedAt: Scalars['DateTime']['output'];
  /** User who granted access. */
  grantedBy: Maybe<User>;
  /** Unique identifier. */
  id: Scalars['ID']['output'];
  /**
   * Whether this member is the organization owner.
   * Owner bypasses all authorization checks within the organization.
   * Only applicable for org-level membership (domain = "org").
   */
  isOwner: Scalars['Boolean']['output'];
  /** Role name. */
  role: Scalars['String']['output'];
  /** User reference. */
  user: User;
};

/** Grant the first role in this domain to an existing organization member. */
export type MemberAccessGrantInput = {
  domain: Scalars['String']['input'];
  role: Scalars['String']['input'];
  userId: Scalars['ID']['input'];
};

/** Input for removing member's access. */
export type MemberAccessRemoveInput = {
  /** Domain to remove access from. */
  domain: Scalars['String']['input'];
  /** User ID. */
  userId: Scalars['ID']['input'];
};

/** Input for inviting a member to organization. */
export type MemberInviteInput = {
  /** Email address of the user to invite. */
  email: Scalars['Email']['input'];
  /** Role assignments (at least one required). */
  roles: Array<RoleAssignment>;
};

/** Input for removing a member from organization. */
export type MemberRemoveInput = {
  /** User ID of the member to remove. */
  userId: Scalars['ID']['input'];
};

/** Input for changing member's role. */
export type MemberRoleChangeInput = {
  /** Domain ("org" for organization, or "project:{uuid}"). */
  domain: Scalars['String']['input'];
  /** New role name. */
  role: Scalars['String']['input'];
  /** User ID. */
  userId: Scalars['ID']['input'];
};

/**
 * Membership — universal container for members and roles.
 * Used for both Organization and Project.
 * Domain determines context: orgId for org-level, projectId for project-level.
 */
export type Membership = {
  __typename?: 'Membership';
  /** Available resources for role editor (org-level only). */
  availableResources: Maybe<Array<ResourceDefinition>>;
  /** Domain identifier ("org" for organization, or "project:uuid"). */
  domain: Scalars['String']['output'];
  /** All members with access to this domain. */
  members: Array<Member>;
  /** Organization ID (required for casbin queries). */
  organizationId: Scalars['ID']['output'];
  /** All roles available in this organization. */
  roles: Array<Role>;
};

export type Mutation = {
  __typename?: 'Mutation';
  /** Create an application realm. */
  applicationCreate: ApplicationCreatePayload;
  /** Update application metadata. */
  applicationUpdate: ApplicationUpdatePayload;
  /** Create an organization owned by the current user or accept an owner invitation. */
  organizationCreate: OrganizationCreatePayload;
  /** Request organization deletion with a 30-day recovery period. */
  organizationDelete: OrganizationDeletePayload;
  /**
   * Update organization.
   * All operations commit together. Fields require org.profile:write.
   * Ownership requires a reauthenticated recipient with the system admin role. Invite, grant and change
   * require org.members:write and delegation. Removals require org.members:admin.
   * Roles run last. Creation and editing require org.roles:write, deletion requires org.roles:admin.
   */
  organizationUpdate: OrganizationUpdatePayload;
  /** Create a new project. */
  projectCreate: ProjectCreatePayload;
  /** Request project deletion with a 30-day recovery period. */
  projectDelete: ProjectDeletePayload;
  /** Replace the name and display name of the selected project together. */
  projectUpdate: ProjectUpdatePayload;
  /** Propose a transfer to an active organization administrator without changing the owner. */
  proposeOwnership: OwnershipProposalPayload;
  userUpdate: UserUpdatePayload;
};


export type MutationApplicationCreateArgs = {
  input: ApplicationCreateInput;
};


export type MutationApplicationUpdateArgs = {
  applicationId: Scalars['ID']['input'];
  operations: ApplicationUpdateInput;
  organizationId: Scalars['ID']['input'];
};


export type MutationOrganizationCreateArgs = {
  input: OrganizationCreateInput;
};


export type MutationOrganizationDeleteArgs = {
  commandKey: Scalars['String']['input'];
  handle: Scalars['String']['input'];
  organizationId: Scalars['ID']['input'];
};


export type MutationOrganizationUpdateArgs = {
  operations: OrganizationUpdateInput;
  organizationId: Scalars['ID']['input'];
};


export type MutationProjectCreateArgs = {
  input: ProjectCreateInput;
};


export type MutationProjectDeleteArgs = {
  commandKey: Scalars['String']['input'];
  projectId: Scalars['ID']['input'];
};


export type MutationProjectUpdateArgs = {
  operations: ProjectUpdateInput;
  projectId: Scalars['ID']['input'];
};


export type MutationProposeOwnershipArgs = {
  commandKey: Scalars['String']['input'];
  organizationId: Scalars['ID']['input'];
  recipientId: Scalars['ID']['input'];
};


export type MutationUserUpdateArgs = {
  operations: UserUpdateInput;
};

/**
 * An object addressable by a Relay global ID.
 *
 * Consumers must treat the encoded ID as opaque.
 */
export type Node = {
  /** Relay global ID of the object. */
  id: Scalars['ID']['output'];
};

/**
 * Organization - top level entity for multi-tenancy.
 * Users belong to organizations, organizations contain projects.
 */
export type Organization = Node & {
  __typename?: 'Organization';
  application: Maybe<Application>;
  /** Applications owned by this organization. */
  applications: ApplicationConnection;
  /** Timestamp when the organization was created. */
  createdAt: Scalars['DateTime']['output'];
  /** Display name (e.g., "Acme Corp"). */
  displayName: Scalars['String']['output'];
  /** Unique identifier. */
  id: Scalars['ID']['output'];
  /** Organization logo (from Media service). */
  logo: Maybe<File>;
  /** All memberships, including users without assignments. Requires org.members:read. */
  members: OrganizationMemberConnection;
  /** Membership info (members + roles). Domain = orgId. */
  membership: Membership;
  /** URL-friendly unique identifier. */
  name: Scalars['String']['output'];
  /** Timestamp when the organization was last updated. */
  updatedAt: Maybe<Scalars['DateTime']['output']>;
};


/**
 * Organization - top level entity for multi-tenancy.
 * Users belong to organizations, organizations contain projects.
 */
export type OrganizationApplicationArgs = {
  id: Scalars['ID']['input'];
};


/**
 * Organization - top level entity for multi-tenancy.
 * Users belong to organizations, organizations contain projects.
 */
export type OrganizationApplicationsArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  before?: InputMaybe<Scalars['String']['input']>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
  orderBy?: InputMaybe<Array<ApplicationOrderByInput>>;
  where?: InputMaybe<ApplicationWhereInput>;
};


/**
 * Organization - top level entity for multi-tenancy.
 * Users belong to organizations, organizations contain projects.
 */
export type OrganizationMembersArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  before?: InputMaybe<Scalars['String']['input']>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
};

/** A connection to a list of Organization items. */
export type OrganizationConnection = {
  __typename?: 'OrganizationConnection';
  /** Edges in the returned page, each containing a resource and its pagination cursor. */
  edges: Array<OrganizationEdge>;
  /**
   * Page boundaries and availability of adjacent pages. Use the returned cursors with the pagination
   * arguments.
   */
  pageInfo: PageInfo;
  /** The total number of organizations. */
  totalCount: Scalars['Int']['output'];
};

/** Input for creating an organization. */
export type OrganizationCreateInput = {
  /** Optional retry key of 1 to 200 characters after trimming. */
  commandKey?: InputMaybe<Scalars['String']['input']>;
  /** Display name. */
  displayName: Scalars['String']['input'];
  /** Invitation accepted by the verified recipient. */
  invitationId?: InputMaybe<Scalars['ID']['input']>;
  /** URL-friendly unique identifier. */
  name: Scalars['String']['input'];
};

export type OrganizationCreatePayload = {
  __typename?: 'OrganizationCreatePayload';
  organization: Maybe<Organization>;
  userErrors: Array<GenericUserError>;
};

export type OrganizationDeletePayload = {
  __typename?: 'OrganizationDeletePayload';
  cutoffAt: Maybe<Scalars['String']['output']>;
  lifecycleGeneration: Maybe<Scalars['Int']['output']>;
  organizationId: Maybe<Scalars['ID']['output']>;
  purgeDeadlineAt: Maybe<Scalars['String']['output']>;
  requestId: Maybe<Scalars['ID']['output']>;
  state: Maybe<Scalars['String']['output']>;
  userErrors: Array<GenericUserError>;
};

/** An edge in an Organization connection. */
export type OrganizationEdge = {
  __typename?: 'OrganizationEdge';
  /**
   * Opaque cursor identifying this position in the connection. Pass it as after or before to request
   * an adjacent page.
   */
  cursor: Scalars['String']['output'];
  /** The resource associated with this edge. */
  node: Organization;
};

export type OrganizationFieldsInput = {
  /** New display name. */
  displayName?: InputMaybe<Scalars['String']['input']>;
  /** Media file ID for the logo. Pass null to remove logo. */
  logoId?: InputMaybe<Scalars['ID']['input']>;
  /** New name (URL-friendly identifier). */
  name?: InputMaybe<Scalars['String']['input']>;
};

/** Supply exactly one non-empty organization key. */
export type OrganizationLookupInput = {
  id?: InputMaybe<Scalars['ID']['input']>;
  name?: InputMaybe<Scalars['String']['input']>;
};

export type OrganizationMember = {
  __typename?: 'OrganizationMember';
  id: Scalars['ID']['output'];
  isOwner: Scalars['Boolean']['output'];
  user: User;
};

export type OrganizationMemberConnection = {
  __typename?: 'OrganizationMemberConnection';
  edges: Array<OrganizationMemberEdge>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

export type OrganizationMemberEdge = {
  __typename?: 'OrganizationMemberEdge';
  cursor: Scalars['String']['output'];
  node: OrganizationMember;
};

export enum OrganizationMemberOperationAction {
  ChangeRole = 'CHANGE_ROLE',
  GrantAccess = 'GRANT_ACCESS',
  Invite = 'INVITE',
  Remove = 'REMOVE',
  RemoveAccess = 'REMOVE_ACCESS'
}

export type OrganizationMemberOperationInput = {
  action: OrganizationMemberOperationAction;
  changeRole?: InputMaybe<MemberRoleChangeInput>;
  grantAccess?: InputMaybe<MemberAccessGrantInput>;
  invite?: InputMaybe<MemberInviteInput>;
  remove?: InputMaybe<MemberRemoveInput>;
  removeAccess?: InputMaybe<MemberAccessRemoveInput>;
};

export type OrganizationOperationResult = {
  __typename?: 'OrganizationOperationResult';
  applied: Scalars['Boolean']['output'];
  entityId: Maybe<Scalars['ID']['output']>;
  errors: Array<GenericUserError>;
  member: Maybe<Member>;
  position: Scalars['Int']['output'];
  role: Maybe<Role>;
  type: OrganizationOperationType;
};

export enum OrganizationOperationType {
  Fields = 'FIELDS',
  Member = 'MEMBER',
  Ownership = 'OWNERSHIP',
  Role = 'ROLE'
}

/** Ordering configuration for Organization. */
export type OrganizationOrderByInput = {
  /** Sort direction. */
  direction: SortDirection;
  /** Field to order by. */
  field: OrganizationOrderField;
};

/** Fields available for sorting Organization. */
export enum OrganizationOrderField {
  /** Sort by createdAt */
  CreatedAt = 'createdAt',
  /** Sort by displayName */
  DisplayName = 'displayName',
  /** Sort by name */
  Name = 'name',
  /** Sort by updatedAt */
  UpdatedAt = 'updatedAt'
}

export type OrganizationOwnershipOperationInput = {
  /** Stable retry key for the entire atomic update. */
  commandKey: Scalars['String']['input'];
  /** Open proposal addressed to the authenticated recipient. */
  proposalId: Scalars['ID']['input'];
};

export type OrganizationRoleDeleteInput = {
  roleId: Scalars['ID']['input'];
};

export enum OrganizationRoleOperationAction {
  Create = 'CREATE',
  Delete = 'DELETE',
  Update = 'UPDATE'
}

/** Supply exactly the branch matching action. Role IDs must already exist. */
export type OrganizationRoleOperationInput = {
  action: OrganizationRoleOperationAction;
  create?: InputMaybe<RoleCreateInput>;
  delete?: InputMaybe<OrganizationRoleDeleteInput>;
  update?: InputMaybe<OrganizationRoleUpdateInput>;
};

export type OrganizationRoleUpdateInput = {
  operations: RoleUpdateInput;
  roleId: Scalars['ID']['input'];
};

/** Input for updating organization. */
export type OrganizationUpdateInput = {
  fields?: InputMaybe<OrganizationFieldsInput>;
  members?: InputMaybe<Array<OrganizationMemberOperationInput>>;
  ownership?: InputMaybe<OrganizationOwnershipOperationInput>;
  roles?: InputMaybe<Array<OrganizationRoleOperationInput>>;
};

export type OrganizationUpdatePayload = {
  __typename?: 'OrganizationUpdatePayload';
  operationResults: Array<OrganizationOperationResult>;
  organization: Maybe<Organization>;
  userErrors: Array<GenericUserError>;
};

/** Filter conditions for Organization. */
export type OrganizationWhereInput = {
  /** Matches resources that satisfy every supplied condition. */
  _and?: InputMaybe<Array<OrganizationWhereInput>>;
  /** Matches resources that do not satisfy the supplied condition. */
  _not?: InputMaybe<OrganizationWhereInput>;
  /** Matches resources that satisfy at least one supplied condition. */
  _or?: InputMaybe<Array<OrganizationWhereInput>>;
  /** Filter by createdAt. */
  createdAt?: InputMaybe<DateTimeFilter>;
  /** Filter by displayName. */
  displayName?: InputMaybe<StringFilter>;
  /** Filter by id. */
  id?: InputMaybe<IdFilter>;
  /** Filter by name. */
  name?: InputMaybe<StringFilter>;
  /** Filter by updatedAt. */
  updatedAt?: InputMaybe<DateTimeFilter>;
};

export type OwnershipOffer = {
  __typename?: 'OwnershipOffer';
  displayName: Scalars['String']['output'];
  handle: Scalars['String']['output'];
  id: Scalars['ID']['output'];
  kind: Scalars['String']['output'];
};

export type OwnershipProposalPayload = {
  __typename?: 'OwnershipProposalPayload';
  proposalId: Maybe<Scalars['ID']['output']>;
  userErrors: Array<GenericUserError>;
};

/** Relay pagination metadata shared with existing Admin subgraphs. */
export type PageInfo = {
  __typename?: 'PageInfo';
  /** Opaque cursor of the last edge, or null for an empty page. */
  endCursor: Maybe<Scalars['String']['output']>;
  /** Whether another page exists after endCursor. */
  hasNextPage: Scalars['Boolean']['output'];
  /** Whether another page exists before startCursor. */
  hasPreviousPage: Scalars['Boolean']['output'];
  /** Opaque cursor of the first edge, or null for an empty page. */
  startCursor: Maybe<Scalars['String']['output']>;
};

/** An organization-owned tenant and authorization domain. */
export type Project = Node & {
  __typename?: 'Project';
  createdAt: Scalars['DateTime']['output'];
  displayName: Scalars['String']['output'];
  id: Scalars['ID']['output'];
  membership: Membership;
  /** Globally unique slug of a non-deleted project. */
  name: Scalars['String']['output'];
  organization: Maybe<Organization>;
  status: ProjectStatus;
  updatedAt: Scalars['DateTime']['output'];
};

export type ProjectConnection = {
  __typename?: 'ProjectConnection';
  edges: Array<ProjectEdge>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

export type ProjectCreateInput = {
  displayName: Scalars['String']['input'];
  name: Scalars['String']['input'];
  organizationId: Scalars['ID']['input'];
  status?: InputMaybe<ProjectStatus>;
};

export type ProjectCreatePayload = {
  __typename?: 'ProjectCreatePayload';
  project: Maybe<Project>;
  userErrors: Array<GenericUserError>;
};

export type ProjectDeletePayload = {
  __typename?: 'ProjectDeletePayload';
  cutoffAt: Maybe<Scalars['String']['output']>;
  lifecycleGeneration: Maybe<Scalars['Int']['output']>;
  projectId: Maybe<Scalars['ID']['output']>;
  purgeDeadlineAt: Maybe<Scalars['String']['output']>;
  requestId: Maybe<Scalars['ID']['output']>;
  state: Maybe<Scalars['String']['output']>;
  userErrors: Array<GenericUserError>;
};

export type ProjectEdge = {
  __typename?: 'ProjectEdge';
  cursor: Scalars['String']['output'];
  node: Project;
};

export type ProjectIdentityInput = {
  displayName: Scalars['String']['input'];
  name: Scalars['String']['input'];
};

export enum ProjectStatus {
  Active = 'ACTIVE',
  Inactive = 'INACTIVE'
}

export type ProjectUpdateInput = {
  identity: ProjectIdentityInput;
};

export type ProjectUpdateOperationResult = {
  __typename?: 'ProjectUpdateOperationResult';
  applied: Scalars['Boolean']['output'];
  entityId: Maybe<Scalars['ID']['output']>;
  errors: Array<GenericUserError>;
  type: ProjectUpdateOperationType;
};

export enum ProjectUpdateOperationType {
  IdentityUpdate = 'IDENTITY_UPDATE'
}

export type ProjectUpdatePayload = {
  __typename?: 'ProjectUpdatePayload';
  operationResults: Array<ProjectUpdateOperationResult>;
  project: Maybe<Project>;
  userErrors: Array<GenericUserError>;
};

export type Query = {
  __typename?: 'Query';
  /**
   * Check authorization for current user.
   * Used for server-side permission checks.
   * A decision does not authorize later operations.
   */
  authorizationCheck: AuthorizePayload;
  /** Returns the current project from context. */
  currentProject: Maybe<Project>;
  /** Returns current authenticated admin user. */
  currentUser: Maybe<User>;
  organization: Maybe<Organization>;
  /**
   * Returns all organizations the current user has access to with cursor pagination.
   * Returns empty connection if not authenticated.
   */
  organizations: OrganizationConnection;
  ownershipOffers: Array<OwnershipOffer>;
  /** Returns all projects accessible to the current user in the organization. */
  projects: ProjectConnection;
  tenantInstance: Maybe<TenantInstance>;
};


export type QueryAuthorizationCheckArgs = {
  input: AuthorizeInput;
};


export type QueryOrganizationArgs = {
  by: OrganizationLookupInput;
};


export type QueryOrganizationsArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  before?: InputMaybe<Scalars['String']['input']>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
  orderBy?: InputMaybe<Array<OrganizationOrderByInput>>;
  where?: InputMaybe<OrganizationWhereInput>;
};


export type QueryProjectsArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  before?: InputMaybe<Scalars['String']['input']>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
  organizationId: Scalars['ID']['input'];
};

/** Resource definition for role editor UI. */
export type ResourceDefinition = {
  __typename?: 'ResourceDefinition';
  /** Available actions for resource. */
  actions: Array<Scalars['String']['output']>;
  /** Resource description. */
  description: Maybe<Scalars['String']['output']>;
  /** Display name. */
  displayName: Maybe<Scalars['String']['output']>;
  /** Resource name (e.g.: org.profile, project.members). */
  name: Scalars['String']['output'];
};

/** Read-only management metadata for an IAM resource. */
export type ResourceManagement = {
  __typename?: 'ResourceManagement';
  /** Linked owner id, when mode is SERVICE. */
  linkedOwnerId: Maybe<Scalars['ID']['output']>;
  /** Linked owner type, when mode is SERVICE. */
  linkedOwnerType: Maybe<Scalars['String']['output']>;
  /** Linked service owner, when mode is SERVICE. */
  linkedService: Maybe<Scalars['String']['output']>;
  /** Current management mode. */
  mode: ResourceManagementMode;
  /** Whether generic organization Admin mutations may change this resource. */
  mutableFromOrganizationAdmin: Scalars['Boolean']['output'];
};

/** How an IAM resource lifecycle is managed. */
export enum ResourceManagementMode {
  /** The resource is managed by the organization. */
  Organization = 'ORGANIZATION',
  /** The resource is managed by a linked service owner. */
  Service = 'SERVICE'
}

/** Role with permissions - universal, can be assigned at any level. */
export type Role = {
  __typename?: 'Role';
  /** Role creation date. */
  createdAt: Maybe<Scalars['DateTime']['output']>;
  /** Role description. */
  description: Maybe<Scalars['String']['output']>;
  /** Human-readable display name. */
  displayName: Scalars['String']['output'];
  /**
   * Domain scope for this role.
   * - "org" = organization-level role
   * - "project:{uuid}" = project-specific role
   */
  domain: Scalars['String']['output'];
  /** Unique identifier. */
  id: Scalars['ID']['output'];
  /** System role cannot be deleted or modified. */
  isSystem: Scalars['Boolean']['output'];
  /** Unique role name within organization (e.g.: admin, manager, viewer). */
  name: Scalars['String']['output'];
  /** Role permissions. */
  permissions: Array<RolePermission>;
  /** Role last update date. */
  updatedAt: Maybe<Scalars['DateTime']['output']>;
};

/** Role assignment - assigns role to user in specific domain. */
export type RoleAssignment = {
  /** Domain ID ("org" for organization, or "project:{uuid}"). */
  domain: Scalars['String']['input'];
  /** Role name. */
  role: Scalars['String']['input'];
};

/** Input for creating a role. */
export type RoleCreateInput = {
  /** Description. */
  description?: InputMaybe<Scalars['String']['input']>;
  /** Display name. */
  displayName: Scalars['String']['input'];
  /**
   * Domain scope for role.
   * - "org" = organization-level role
   * - "project:{uuid}" = project-specific role
   */
  domain: Scalars['String']['input'];
  /** Unique role name (slug). */
  name: Scalars['String']['input'];
  /** Role permissions. */
  permissions: Array<RolePermissionInput>;
};

/** Role permission - access to resource with specific actions. */
export type RolePermission = {
  __typename?: 'RolePermission';
  /** Allowed actions (e.g.: create, read, update, delete). */
  actions: Array<Scalars['String']['output']>;
  /** Resource name (e.g.: org.profile, project.members). */
  resource: Scalars['String']['output'];
};

/** Input for role permission. */
export type RolePermissionInput = {
  /** Action level (read, write, admin). Higher levels include lower ones. */
  action: Action;
  /** Resource (e.g.: org.profile, project.members). */
  resource: Scalars['String']['input'];
};

/** Input for updating a role. */
export type RoleUpdateInput = {
  /** New description. */
  description?: InputMaybe<Scalars['String']['input']>;
  /** New display name. */
  displayName?: InputMaybe<Scalars['String']['input']>;
  /** New permissions (completely replaces existing). */
  permissions?: InputMaybe<Array<RolePermissionInput>>;
};

/** Sort direction. */
export enum SortDirection {
  Asc = 'asc',
  Desc = 'desc'
}

/** Filter operators for String fields. */
export type StringFilter = {
  /** Matches text containing the supplied substring using case-sensitive comparison. */
  _contains?: InputMaybe<Scalars['String']['input']>;
  /** Matches text containing the supplied substring using case-insensitive comparison. */
  _containsi?: InputMaybe<Scalars['String']['input']>;
  /** Matches text ending with the supplied suffix using case-sensitive comparison. */
  _endsWith?: InputMaybe<Scalars['String']['input']>;
  /** Matches text ending with the supplied suffix using case-insensitive comparison. */
  _endsWithi?: InputMaybe<Scalars['String']['input']>;
  /** Matches values equal to the supplied value. */
  _eq?: InputMaybe<Scalars['String']['input']>;
  /** Matches values equal to any value in the supplied list. */
  _in?: InputMaybe<Array<Scalars['String']['input']>>;
  /** Tests for null when true and for a non-null value when false. */
  _is?: InputMaybe<Scalars['Boolean']['input']>;
  /** Tests for a non-null value when true and for null when false. */
  _isNot?: InputMaybe<Scalars['Boolean']['input']>;
  /** Matches values different from the supplied value. */
  _neq?: InputMaybe<Scalars['String']['input']>;
  /** Matches text without the supplied substring using case-sensitive comparison. */
  _notContains?: InputMaybe<Scalars['String']['input']>;
  /** Matches text without the supplied substring using case-insensitive comparison. */
  _notContainsi?: InputMaybe<Scalars['String']['input']>;
  /** Excludes values equal to any value in the supplied list. */
  _notIn?: InputMaybe<Array<Scalars['String']['input']>>;
  /** Matches text beginning with the supplied prefix using case-sensitive comparison. */
  _startsWith?: InputMaybe<Scalars['String']['input']>;
  /** Matches text beginning with the supplied prefix using case-insensitive comparison. */
  _startsWithi?: InputMaybe<Scalars['String']['input']>;
};

export type TenantInstance = {
  __typename?: 'TenantInstance';
  banner: Scalars['String']['output'];
  defaultLocale: Scalars['String']['output'];
  maintenance: Scalars['Boolean']['output'];
  name: Scalars['String']['output'];
  registration: Scalars['String']['output'];
};

/** User type representing admin users (CMS/backoffice). */
export type User = {
  __typename?: 'User';
  /** User's avatar image (from Media service). */
  avatar: Maybe<File>;
  /** The date and time when the user was created. */
  createdAt: Maybe<Scalars['DateTime']['output']>;
  /** User's email address. */
  email: Scalars['Email']['output'];
  /** Whether the email has been verified. */
  emailVerified: Maybe<Scalars['Boolean']['output']>;
  /** User's first name. */
  firstName: Maybe<Scalars['String']['output']>;
  /** The globally unique ID of the user. */
  id: Scalars['ID']['output'];
  /** Whether the user account is deleted. */
  isDeleted: Maybe<Scalars['Boolean']['output']>;
  /** Whether the user account is forbidden/banned. */
  isForbidden: Maybe<Scalars['Boolean']['output']>;
  /**
   * Whether the user has completed their profile (firstName and lastName are filled).
   * Used for onboarding flow to ensure required fields are present.
   */
  isProfileComplete: Scalars['Boolean']['output'];
  /** User's last name. */
  lastName: Maybe<Scalars['String']['output']>;
  /** User's locale/language preference. */
  locale: Maybe<LocaleCode>;
  /** The date and time when the user was last updated. */
  updatedAt: Maybe<Scalars['DateTime']['output']>;
};

/** Expected mutation error displayable to an authorized Admin user. */
export type UserError = {
  /** Stable machine-readable error code, or null when no narrower code applies. */
  code: Maybe<Scalars['String']['output']>;
  /** Path to the invalid input field, or null for an aggregate-level error. */
  field: Maybe<Array<Scalars['String']['output']>>;
  /** Human-readable error explanation. */
  message: Scalars['String']['output'];
};

export type UserOperationResult = {
  __typename?: 'UserOperationResult';
  applied: Scalars['Boolean']['output'];
  entityId: Maybe<Scalars['ID']['output']>;
  errors: Array<GenericUserError>;
  type: UserOperationType;
};

export enum UserOperationType {
  Profile = 'PROFILE'
}

export type UserUpdateInput = {
  profile: UserUpdateProfileInput;
};

export type UserUpdatePayload = {
  __typename?: 'UserUpdatePayload';
  operationResults: Array<UserOperationResult>;
  user: Maybe<User>;
  userErrors: Array<GenericUserError>;
};

/** Input for updating user profile. */
export type UserUpdateProfileInput = {
  /** Media file ID for the avatar. Pass null to remove avatar. */
  avatarId?: InputMaybe<Scalars['ID']['input']>;
  /** User's first name. */
  firstName?: InputMaybe<Scalars['String']['input']>;
  /** User's last name. */
  lastName?: InputMaybe<Scalars['String']['input']>;
  /** User's locale/language preference. */
  locale?: InputMaybe<LocaleCode>;
};

export type WithIndex<TObject> = TObject & Record<string, any>;
export type ResolversObject<TObject> = WithIndex<TObject>;

export type ResolverTypeWrapper<T> = Promise<T> | T;

export type ReferenceResolver<TResult, TReference, TContext> = (
      reference: TReference,
      context: TContext,
      info: GraphQLResolveInfo
    ) => Promise<TResult> | TResult;

      type ScalarCheck<T, S> = S extends true ? T : NullableCheck<T, S>;
      type NullableCheck<T, S> = Maybe<T> extends T ? Maybe<ListCheck<NonNullable<T>, S>> : ListCheck<T, S>;
      type ListCheck<T, S> = T extends (infer U)[] ? NullableCheck<U, S>[] : GraphQLRecursivePick<T, S>;
      export type GraphQLRecursivePick<T, S> = { [K in keyof T & keyof S]: ScalarCheck<T[K], S[K]> };
    

export type ResolverWithResolve<TResult, TParent, TContext, TArgs> = {
  resolve: ResolverFn<TResult, TParent, TContext, TArgs>;
};
export type Resolver<TResult, TParent = {}, TContext = {}, TArgs = {}> = ResolverFn<TResult, TParent, TContext, TArgs> | ResolverWithResolve<TResult, TParent, TContext, TArgs>;

export type ResolverFn<TResult, TParent, TContext, TArgs> = (
  parent: TParent,
  args: TArgs,
  context: TContext,
  info: GraphQLResolveInfo
) => Promise<TResult> | TResult;

export type SubscriptionSubscribeFn<TResult, TParent, TContext, TArgs> = (
  parent: TParent,
  args: TArgs,
  context: TContext,
  info: GraphQLResolveInfo
) => AsyncIterable<TResult> | Promise<AsyncIterable<TResult>>;

export type SubscriptionResolveFn<TResult, TParent, TContext, TArgs> = (
  parent: TParent,
  args: TArgs,
  context: TContext,
  info: GraphQLResolveInfo
) => TResult | Promise<TResult>;

export interface SubscriptionSubscriberObject<TResult, TKey extends string, TParent, TContext, TArgs> {
  subscribe: SubscriptionSubscribeFn<{ [key in TKey]: TResult }, TParent, TContext, TArgs>;
  resolve?: SubscriptionResolveFn<TResult, { [key in TKey]: TResult }, TContext, TArgs>;
}

export interface SubscriptionResolverObject<TResult, TParent, TContext, TArgs> {
  subscribe: SubscriptionSubscribeFn<any, TParent, TContext, TArgs>;
  resolve: SubscriptionResolveFn<TResult, any, TContext, TArgs>;
}

export type SubscriptionObject<TResult, TKey extends string, TParent, TContext, TArgs> =
  | SubscriptionSubscriberObject<TResult, TKey, TParent, TContext, TArgs>
  | SubscriptionResolverObject<TResult, TParent, TContext, TArgs>;

export type SubscriptionResolver<TResult, TKey extends string, TParent = {}, TContext = {}, TArgs = {}> =
  | ((...args: any[]) => SubscriptionObject<TResult, TKey, TParent, TContext, TArgs>)
  | SubscriptionObject<TResult, TKey, TParent, TContext, TArgs>;

export type TypeResolveFn<TTypes, TParent = {}, TContext = {}> = (
  parent: TParent,
  context: TContext,
  info: GraphQLResolveInfo
) => Maybe<TTypes> | Promise<Maybe<TTypes>>;

export type IsTypeOfResolverFn<T = {}, TContext = {}> = (obj: T, context: TContext, info: GraphQLResolveInfo) => boolean | Promise<boolean>;

export type NextResolverFn<T> = () => Promise<T>;

export type DirectiveResolverFn<TResult = {}, TParent = {}, TContext = {}, TArgs = {}> = (
  next: NextResolverFn<TResult>,
  parent: TParent,
  args: TArgs,
  context: TContext,
  info: GraphQLResolveInfo
) => TResult | Promise<TResult>;


/** Mapping of interface types */
export type ResolversInterfaceTypes<_RefType extends Record<string, unknown>> = ResolversObject<{
  Node: ( Application ) | ( ApplicationOAuthClient ) | ( ApplicationUser ) | ( ApplicationUserLinkedAccount ) | ( Organization ) | ( Project );
  UserError: ( GenericUserError );
}>;

/** Mapping between all available schema types and the resolvers types */
export type ResolversTypes = ResolversObject<{
  Action: Action;
  Application: ResolverTypeWrapper<Application>;
  String: ResolverTypeWrapper<Scalars['String']['output']>;
  ID: ResolverTypeWrapper<Scalars['ID']['output']>;
  Int: ResolverTypeWrapper<Scalars['Int']['output']>;
  ApplicationArchiveInput: ApplicationArchiveInput;
  ApplicationArchivePayload: ResolverTypeWrapper<ApplicationArchivePayload>;
  ApplicationAuthConfiguration: ResolverTypeWrapper<ApplicationAuthConfiguration>;
  Boolean: ResolverTypeWrapper<Scalars['Boolean']['output']>;
  ApplicationAuthEmailDeliveryConfiguration: ResolverTypeWrapper<ApplicationAuthEmailDeliveryConfiguration>;
  ApplicationAuthEmailDeliveryInput: ApplicationAuthEmailDeliveryInput;
  ApplicationAuthMethod: ResolverTypeWrapper<ApplicationAuthMethod>;
  ApplicationAuthMethodCapability: ApplicationAuthMethodCapability;
  ApplicationAuthMethodId: ResolverTypeWrapper<Scalars['ApplicationAuthMethodId']['output']>;
  ApplicationAuthMethodPayload: ResolverTypeWrapper<ApplicationAuthMethodPayload>;
  ApplicationAuthMethodUpdateInput: ApplicationAuthMethodUpdateInput;
  ApplicationAuthProtocolUrls: ResolverTypeWrapper<ApplicationAuthProtocolUrls>;
  ApplicationAuthProvider: ResolverTypeWrapper<ApplicationAuthProvider>;
  ApplicationAuthProviderCallbackUrl: ResolverTypeWrapper<ApplicationAuthProviderCallbackUrl>;
  ApplicationAuthProviderConfigureInput: ApplicationAuthProviderConfigureInput;
  ApplicationAuthProviderCredentialsDeleteInput: ApplicationAuthProviderCredentialsDeleteInput;
  ApplicationAuthProviderCredentialsRotateInput: ApplicationAuthProviderCredentialsRotateInput;
  ApplicationAuthProviderName: ApplicationAuthProviderName;
  ApplicationAuthProviderOperationAction: ApplicationAuthProviderOperationAction;
  ApplicationAuthProviderOperationInput: ApplicationAuthProviderOperationInput;
  ApplicationAuthProviderPayload: ResolverTypeWrapper<ApplicationAuthProviderPayload>;
  ApplicationAuthProviderUpdateInput: ApplicationAuthProviderUpdateInput;
  ApplicationAuthRealmEnabledSetInput: ApplicationAuthRealmEnabledSetInput;
  ApplicationAuthTrustedOrigin: ResolverTypeWrapper<ApplicationAuthTrustedOrigin>;
  ApplicationAuthUpdateInput: ApplicationAuthUpdateInput;
  ApplicationAuthUpdatePayload: ResolverTypeWrapper<ApplicationAuthUpdatePayload>;
  ApplicationConnection: ResolverTypeWrapper<ApplicationConnection>;
  ApplicationCreateInput: ApplicationCreateInput;
  ApplicationCreatePayload: ResolverTypeWrapper<ApplicationCreatePayload>;
  ApplicationEdge: ResolverTypeWrapper<ApplicationEdge>;
  ApplicationFieldsInput: ApplicationFieldsInput;
  ApplicationLifecycleAction: ApplicationLifecycleAction;
  ApplicationLifecycleOperationInput: ApplicationLifecycleOperationInput;
  ApplicationLifecycleStatus: ApplicationLifecycleStatus;
  ApplicationOAuthClient: ResolverTypeWrapper<ApplicationOAuthClient>;
  ApplicationOAuthClientConnection: ResolverTypeWrapper<ApplicationOAuthClientConnection>;
  ApplicationOAuthClientEdge: ResolverTypeWrapper<ApplicationOAuthClientEdge>;
  ApplicationOAuthClientEnabledSetInput: ApplicationOAuthClientEnabledSetInput;
  ApplicationOAuthClientEnvironment: ApplicationOAuthClientEnvironment;
  ApplicationOAuthClientOperationAction: ApplicationOAuthClientOperationAction;
  ApplicationOAuthClientOperationInput: ApplicationOAuthClientOperationInput;
  ApplicationOAuthClientOrderByInput: ApplicationOAuthClientOrderByInput;
  ApplicationOAuthClientOrderField: ApplicationOAuthClientOrderField;
  ApplicationOAuthClientPayload: ResolverTypeWrapper<ApplicationOAuthClientPayload>;
  ApplicationOAuthClientSecretRotatePayload: ResolverTypeWrapper<ApplicationOAuthClientSecretRotatePayload>;
  ApplicationOAuthClientType: ApplicationOAuthClientType;
  ApplicationOAuthClientUpdateInput: ApplicationOAuthClientUpdateInput;
  ApplicationOAuthClientWhereInput: ApplicationOAuthClientWhereInput;
  ApplicationOAuthTokenEndpointAuthMethod: ApplicationOAuthTokenEndpointAuthMethod;
  ApplicationOperationResult: ResolverTypeWrapper<ApplicationOperationResult>;
  ApplicationOperationType: ApplicationOperationType;
  ApplicationOrderByInput: ApplicationOrderByInput;
  ApplicationOrderField: ApplicationOrderField;
  ApplicationRegistrationMode: ApplicationRegistrationMode;
  ApplicationUpdateInput: ApplicationUpdateInput;
  ApplicationUpdatePayload: ResolverTypeWrapper<ApplicationUpdatePayload>;
  ApplicationUser: ResolverTypeWrapper<ApplicationUser>;
  ApplicationUserAccountUnlinkInput: ApplicationUserAccountUnlinkInput;
  ApplicationUserAccountUnlinkPayload: ResolverTypeWrapper<ApplicationUserAccountUnlinkPayload>;
  ApplicationUserConnection: ResolverTypeWrapper<ApplicationUserConnection>;
  ApplicationUserEdge: ResolverTypeWrapper<ApplicationUserEdge>;
  ApplicationUserLinkedAccount: ResolverTypeWrapper<ApplicationUserLinkedAccount>;
  ApplicationUserOperationAction: ApplicationUserOperationAction;
  ApplicationUserOperationInput: ApplicationUserOperationInput;
  ApplicationUserOrderByInput: ApplicationUserOrderByInput;
  ApplicationUserOrderField: ApplicationUserOrderField;
  ApplicationUserPayload: ResolverTypeWrapper<ApplicationUserPayload>;
  ApplicationUserSecurityMetadata: ResolverTypeWrapper<ApplicationUserSecurityMetadata>;
  ApplicationUserSessionsRevokeAllInput: ApplicationUserSessionsRevokeAllInput;
  ApplicationUserSessionsRevokeAllPayload: ResolverTypeWrapper<ApplicationUserSessionsRevokeAllPayload>;
  ApplicationUserStatus: ApplicationUserStatus;
  ApplicationUserStatusSetInput: ApplicationUserStatusSetInput;
  ApplicationUserWhereInput: ApplicationUserWhereInput;
  ApplicationWhereInput: ApplicationWhereInput;
  AuthorizeInput: AuthorizeInput;
  AuthorizePayload: ResolverTypeWrapper<AuthorizePayload>;
  BigInt: ResolverTypeWrapper<Scalars['BigInt']['output']>;
  CalendarDate: ResolverTypeWrapper<Scalars['CalendarDate']['output']>;
  DateTime: ResolverTypeWrapper<Scalars['DateTime']['output']>;
  DateTimeFilter: DateTimeFilter;
  Decimal: ResolverTypeWrapper<Scalars['Decimal']['output']>;
  Email: ResolverTypeWrapper<Scalars['Email']['output']>;
  File: ResolverTypeWrapper<File>;
  GenericUserError: ResolverTypeWrapper<GenericUserError>;
  IDFilter: IdFilter;
  JSON: ResolverTypeWrapper<Scalars['JSON']['output']>;
  LocalDateTime: ResolverTypeWrapper<Scalars['LocalDateTime']['output']>;
  LocaleCode: LocaleCode;
  Member: ResolverTypeWrapper<Member>;
  MemberAccessGrantInput: MemberAccessGrantInput;
  MemberAccessRemoveInput: MemberAccessRemoveInput;
  MemberInviteInput: MemberInviteInput;
  MemberRemoveInput: MemberRemoveInput;
  MemberRoleChangeInput: MemberRoleChangeInput;
  Membership: ResolverTypeWrapper<Membership>;
  Mutation: ResolverTypeWrapper<{}>;
  Node: ResolverTypeWrapper<ResolversInterfaceTypes<ResolversTypes>['Node']>;
  Organization: ResolverTypeWrapper<Organization>;
  OrganizationConnection: ResolverTypeWrapper<OrganizationConnection>;
  OrganizationCreateInput: OrganizationCreateInput;
  OrganizationCreatePayload: ResolverTypeWrapper<OrganizationCreatePayload>;
  OrganizationDeletePayload: ResolverTypeWrapper<OrganizationDeletePayload>;
  OrganizationEdge: ResolverTypeWrapper<OrganizationEdge>;
  OrganizationFieldsInput: OrganizationFieldsInput;
  OrganizationLookupInput: OrganizationLookupInput;
  OrganizationMember: ResolverTypeWrapper<OrganizationMember>;
  OrganizationMemberConnection: ResolverTypeWrapper<OrganizationMemberConnection>;
  OrganizationMemberEdge: ResolverTypeWrapper<OrganizationMemberEdge>;
  OrganizationMemberOperationAction: OrganizationMemberOperationAction;
  OrganizationMemberOperationInput: OrganizationMemberOperationInput;
  OrganizationOperationResult: ResolverTypeWrapper<OrganizationOperationResult>;
  OrganizationOperationType: OrganizationOperationType;
  OrganizationOrderByInput: OrganizationOrderByInput;
  OrganizationOrderField: OrganizationOrderField;
  OrganizationOwnershipOperationInput: OrganizationOwnershipOperationInput;
  OrganizationRoleDeleteInput: OrganizationRoleDeleteInput;
  OrganizationRoleOperationAction: OrganizationRoleOperationAction;
  OrganizationRoleOperationInput: OrganizationRoleOperationInput;
  OrganizationRoleUpdateInput: OrganizationRoleUpdateInput;
  OrganizationUpdateInput: OrganizationUpdateInput;
  OrganizationUpdatePayload: ResolverTypeWrapper<OrganizationUpdatePayload>;
  OrganizationWhereInput: OrganizationWhereInput;
  OwnershipOffer: ResolverTypeWrapper<OwnershipOffer>;
  OwnershipProposalPayload: ResolverTypeWrapper<OwnershipProposalPayload>;
  PageInfo: ResolverTypeWrapper<PageInfo>;
  Project: ResolverTypeWrapper<Project>;
  ProjectConnection: ResolverTypeWrapper<ProjectConnection>;
  ProjectCreateInput: ProjectCreateInput;
  ProjectCreatePayload: ResolverTypeWrapper<ProjectCreatePayload>;
  ProjectDeletePayload: ResolverTypeWrapper<ProjectDeletePayload>;
  ProjectEdge: ResolverTypeWrapper<ProjectEdge>;
  ProjectIdentityInput: ProjectIdentityInput;
  ProjectStatus: ProjectStatus;
  ProjectUpdateInput: ProjectUpdateInput;
  ProjectUpdateOperationResult: ResolverTypeWrapper<ProjectUpdateOperationResult>;
  ProjectUpdateOperationType: ProjectUpdateOperationType;
  ProjectUpdatePayload: ResolverTypeWrapper<ProjectUpdatePayload>;
  Query: ResolverTypeWrapper<{}>;
  ResourceDefinition: ResolverTypeWrapper<ResourceDefinition>;
  ResourceManagement: ResolverTypeWrapper<ResourceManagement>;
  ResourceManagementMode: ResourceManagementMode;
  Role: ResolverTypeWrapper<Role>;
  RoleAssignment: RoleAssignment;
  RoleCreateInput: RoleCreateInput;
  RolePermission: ResolverTypeWrapper<RolePermission>;
  RolePermissionInput: RolePermissionInput;
  RoleUpdateInput: RoleUpdateInput;
  SortDirection: SortDirection;
  StringFilter: StringFilter;
  TenantInstance: ResolverTypeWrapper<TenantInstance>;
  URL: ResolverTypeWrapper<Scalars['URL']['output']>;
  User: ResolverTypeWrapper<User>;
  UserError: ResolverTypeWrapper<ResolversInterfaceTypes<ResolversTypes>['UserError']>;
  UserOperationResult: ResolverTypeWrapper<UserOperationResult>;
  UserOperationType: UserOperationType;
  UserUpdateInput: UserUpdateInput;
  UserUpdatePayload: ResolverTypeWrapper<UserUpdatePayload>;
  UserUpdateProfileInput: UserUpdateProfileInput;
}>;

/** Mapping between all available schema types and the resolvers parents */
export type ResolversParentTypes = ResolversObject<{
  Application: Application;
  String: Scalars['String']['output'];
  ID: Scalars['ID']['output'];
  Int: Scalars['Int']['output'];
  ApplicationArchiveInput: ApplicationArchiveInput;
  ApplicationArchivePayload: ApplicationArchivePayload;
  ApplicationAuthConfiguration: ApplicationAuthConfiguration;
  Boolean: Scalars['Boolean']['output'];
  ApplicationAuthEmailDeliveryConfiguration: ApplicationAuthEmailDeliveryConfiguration;
  ApplicationAuthEmailDeliveryInput: ApplicationAuthEmailDeliveryInput;
  ApplicationAuthMethod: ApplicationAuthMethod;
  ApplicationAuthMethodId: Scalars['ApplicationAuthMethodId']['output'];
  ApplicationAuthMethodPayload: ApplicationAuthMethodPayload;
  ApplicationAuthMethodUpdateInput: ApplicationAuthMethodUpdateInput;
  ApplicationAuthProtocolUrls: ApplicationAuthProtocolUrls;
  ApplicationAuthProvider: ApplicationAuthProvider;
  ApplicationAuthProviderCallbackUrl: ApplicationAuthProviderCallbackUrl;
  ApplicationAuthProviderConfigureInput: ApplicationAuthProviderConfigureInput;
  ApplicationAuthProviderCredentialsDeleteInput: ApplicationAuthProviderCredentialsDeleteInput;
  ApplicationAuthProviderCredentialsRotateInput: ApplicationAuthProviderCredentialsRotateInput;
  ApplicationAuthProviderOperationInput: ApplicationAuthProviderOperationInput;
  ApplicationAuthProviderPayload: ApplicationAuthProviderPayload;
  ApplicationAuthProviderUpdateInput: ApplicationAuthProviderUpdateInput;
  ApplicationAuthRealmEnabledSetInput: ApplicationAuthRealmEnabledSetInput;
  ApplicationAuthTrustedOrigin: ApplicationAuthTrustedOrigin;
  ApplicationAuthUpdateInput: ApplicationAuthUpdateInput;
  ApplicationAuthUpdatePayload: ApplicationAuthUpdatePayload;
  ApplicationConnection: ApplicationConnection;
  ApplicationCreateInput: ApplicationCreateInput;
  ApplicationCreatePayload: ApplicationCreatePayload;
  ApplicationEdge: ApplicationEdge;
  ApplicationFieldsInput: ApplicationFieldsInput;
  ApplicationLifecycleOperationInput: ApplicationLifecycleOperationInput;
  ApplicationOAuthClient: ApplicationOAuthClient;
  ApplicationOAuthClientConnection: ApplicationOAuthClientConnection;
  ApplicationOAuthClientEdge: ApplicationOAuthClientEdge;
  ApplicationOAuthClientEnabledSetInput: ApplicationOAuthClientEnabledSetInput;
  ApplicationOAuthClientOperationInput: ApplicationOAuthClientOperationInput;
  ApplicationOAuthClientOrderByInput: ApplicationOAuthClientOrderByInput;
  ApplicationOAuthClientPayload: ApplicationOAuthClientPayload;
  ApplicationOAuthClientSecretRotatePayload: ApplicationOAuthClientSecretRotatePayload;
  ApplicationOAuthClientUpdateInput: ApplicationOAuthClientUpdateInput;
  ApplicationOAuthClientWhereInput: ApplicationOAuthClientWhereInput;
  ApplicationOperationResult: ApplicationOperationResult;
  ApplicationOrderByInput: ApplicationOrderByInput;
  ApplicationUpdateInput: ApplicationUpdateInput;
  ApplicationUpdatePayload: ApplicationUpdatePayload;
  ApplicationUser: ApplicationUser;
  ApplicationUserAccountUnlinkInput: ApplicationUserAccountUnlinkInput;
  ApplicationUserAccountUnlinkPayload: ApplicationUserAccountUnlinkPayload;
  ApplicationUserConnection: ApplicationUserConnection;
  ApplicationUserEdge: ApplicationUserEdge;
  ApplicationUserLinkedAccount: ApplicationUserLinkedAccount;
  ApplicationUserOperationInput: ApplicationUserOperationInput;
  ApplicationUserOrderByInput: ApplicationUserOrderByInput;
  ApplicationUserPayload: ApplicationUserPayload;
  ApplicationUserSecurityMetadata: ApplicationUserSecurityMetadata;
  ApplicationUserSessionsRevokeAllInput: ApplicationUserSessionsRevokeAllInput;
  ApplicationUserSessionsRevokeAllPayload: ApplicationUserSessionsRevokeAllPayload;
  ApplicationUserStatusSetInput: ApplicationUserStatusSetInput;
  ApplicationUserWhereInput: ApplicationUserWhereInput;
  ApplicationWhereInput: ApplicationWhereInput;
  AuthorizeInput: AuthorizeInput;
  AuthorizePayload: AuthorizePayload;
  BigInt: Scalars['BigInt']['output'];
  CalendarDate: Scalars['CalendarDate']['output'];
  DateTime: Scalars['DateTime']['output'];
  DateTimeFilter: DateTimeFilter;
  Decimal: Scalars['Decimal']['output'];
  Email: Scalars['Email']['output'];
  File: File;
  GenericUserError: GenericUserError;
  IDFilter: IdFilter;
  JSON: Scalars['JSON']['output'];
  LocalDateTime: Scalars['LocalDateTime']['output'];
  Member: Member;
  MemberAccessGrantInput: MemberAccessGrantInput;
  MemberAccessRemoveInput: MemberAccessRemoveInput;
  MemberInviteInput: MemberInviteInput;
  MemberRemoveInput: MemberRemoveInput;
  MemberRoleChangeInput: MemberRoleChangeInput;
  Membership: Membership;
  Mutation: {};
  Node: ResolversInterfaceTypes<ResolversParentTypes>['Node'];
  Organization: Organization;
  OrganizationConnection: OrganizationConnection;
  OrganizationCreateInput: OrganizationCreateInput;
  OrganizationCreatePayload: OrganizationCreatePayload;
  OrganizationDeletePayload: OrganizationDeletePayload;
  OrganizationEdge: OrganizationEdge;
  OrganizationFieldsInput: OrganizationFieldsInput;
  OrganizationLookupInput: OrganizationLookupInput;
  OrganizationMember: OrganizationMember;
  OrganizationMemberConnection: OrganizationMemberConnection;
  OrganizationMemberEdge: OrganizationMemberEdge;
  OrganizationMemberOperationInput: OrganizationMemberOperationInput;
  OrganizationOperationResult: OrganizationOperationResult;
  OrganizationOrderByInput: OrganizationOrderByInput;
  OrganizationOwnershipOperationInput: OrganizationOwnershipOperationInput;
  OrganizationRoleDeleteInput: OrganizationRoleDeleteInput;
  OrganizationRoleOperationInput: OrganizationRoleOperationInput;
  OrganizationRoleUpdateInput: OrganizationRoleUpdateInput;
  OrganizationUpdateInput: OrganizationUpdateInput;
  OrganizationUpdatePayload: OrganizationUpdatePayload;
  OrganizationWhereInput: OrganizationWhereInput;
  OwnershipOffer: OwnershipOffer;
  OwnershipProposalPayload: OwnershipProposalPayload;
  PageInfo: PageInfo;
  Project: Project;
  ProjectConnection: ProjectConnection;
  ProjectCreateInput: ProjectCreateInput;
  ProjectCreatePayload: ProjectCreatePayload;
  ProjectDeletePayload: ProjectDeletePayload;
  ProjectEdge: ProjectEdge;
  ProjectIdentityInput: ProjectIdentityInput;
  ProjectUpdateInput: ProjectUpdateInput;
  ProjectUpdateOperationResult: ProjectUpdateOperationResult;
  ProjectUpdatePayload: ProjectUpdatePayload;
  Query: {};
  ResourceDefinition: ResourceDefinition;
  ResourceManagement: ResourceManagement;
  Role: Role;
  RoleAssignment: RoleAssignment;
  RoleCreateInput: RoleCreateInput;
  RolePermission: RolePermission;
  RolePermissionInput: RolePermissionInput;
  RoleUpdateInput: RoleUpdateInput;
  StringFilter: StringFilter;
  TenantInstance: TenantInstance;
  URL: Scalars['URL']['output'];
  User: User;
  UserError: ResolversInterfaceTypes<ResolversParentTypes>['UserError'];
  UserOperationResult: UserOperationResult;
  UserUpdateInput: UserUpdateInput;
  UserUpdatePayload: UserUpdatePayload;
  UserUpdateProfileInput: UserUpdateProfileInput;
}>;

export type ApplicationResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Application'] = ResolversParentTypes['Application']> = ResolversObject<{
  __resolveReference?: ReferenceResolver<Maybe<ResolversTypes['Application']>, { __typename: 'Application' } & GraphQLRecursivePick<ParentType, {"id":true}>, ContextType>;
  archivedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  auth?: Resolver<ResolversTypes['ApplicationAuthConfiguration'], ParentType, ContextType>;
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  description?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  displayName?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  management?: Resolver<ResolversTypes['ResourceManagement'], ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  oauthClient?: Resolver<Maybe<ResolversTypes['ApplicationOAuthClient']>, ParentType, ContextType, RequireFields<ApplicationOauthClientArgs, 'clientId'>>;
  oauthClients?: Resolver<ResolversTypes['ApplicationOAuthClientConnection'], ParentType, ContextType, Partial<ApplicationOauthClientsArgs>>;
  organization?: Resolver<ResolversTypes['Organization'], ParentType, ContextType>;
  organizationId?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  resource?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  revision?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  status?: Resolver<ResolversTypes['ApplicationLifecycleStatus'], ParentType, ContextType>;
  updatedAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  user?: Resolver<Maybe<ResolversTypes['ApplicationUser']>, ParentType, ContextType, RequireFields<ApplicationUserArgs, 'id'>>;
  users?: Resolver<ResolversTypes['ApplicationUserConnection'], ParentType, ContextType, Partial<ApplicationUsersArgs>>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationArchivePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationArchivePayload'] = ResolversParentTypes['ApplicationArchivePayload']> = ResolversObject<{
  application?: Resolver<Maybe<ResolversTypes['Application']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationAuthConfigurationResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationAuthConfiguration'] = ResolversParentTypes['ApplicationAuthConfiguration']> = ResolversObject<{
  accessTokenTtlSeconds?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  applicationId?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  authMethod?: Resolver<ResolversTypes['ApplicationAuthMethod'], ParentType, ContextType, RequireFields<ApplicationAuthConfigurationAuthMethodArgs, 'id'>>;
  authMethods?: Resolver<Array<ResolversTypes['ApplicationAuthMethod']>, ParentType, ContextType>;
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  defaultLocale?: Resolver<ResolversTypes['LocaleCode'], ParentType, ContextType>;
  emailDelivery?: Resolver<ResolversTypes['ApplicationAuthEmailDeliveryConfiguration'], ParentType, ContextType>;
  emailVerificationRequired?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  idTokenTtlSeconds?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  protocolUrls?: Resolver<ResolversTypes['ApplicationAuthProtocolUrls'], ParentType, ContextType>;
  provider?: Resolver<ResolversTypes['ApplicationAuthProvider'], ParentType, ContextType, RequireFields<ApplicationAuthConfigurationProviderArgs, 'name'>>;
  providers?: Resolver<Array<ResolversTypes['ApplicationAuthProvider']>, ParentType, ContextType>;
  realmEnabled?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  refreshTokenTtlSeconds?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  registrationMode?: Resolver<ResolversTypes['ApplicationRegistrationMode'], ParentType, ContextType>;
  revision?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  sessionTtlSeconds?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  supportedLocales?: Resolver<Array<ResolversTypes['LocaleCode']>, ParentType, ContextType>;
  trustedOrigins?: Resolver<Array<ResolversTypes['ApplicationAuthTrustedOrigin']>, ParentType, ContextType>;
  updatedAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationAuthEmailDeliveryConfigurationResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationAuthEmailDeliveryConfiguration'] = ResolversParentTypes['ApplicationAuthEmailDeliveryConfiguration']> = ResolversObject<{
  configured?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  emailOtpSignInTemplateId?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  emailVerificationTemplateId?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  passwordResetTemplateId?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  senderIdentity?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  transportProfile?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  updatedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  updatedBy?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationAuthMethodResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationAuthMethod'] = ResolversParentTypes['ApplicationAuthMethod']> = ResolversObject<{
  availableCapabilities?: Resolver<Array<ResolversTypes['ApplicationAuthMethodCapability']>, ParentType, ContextType>;
  configured?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  enabledCapabilities?: Resolver<Array<ResolversTypes['ApplicationAuthMethodCapability']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ApplicationAuthMethodId'], ParentType, ContextType>;
  revision?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  updatedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  updatedBy?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export interface ApplicationAuthMethodIdScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['ApplicationAuthMethodId'], any> {
  name: 'ApplicationAuthMethodId';
}

export type ApplicationAuthMethodPayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationAuthMethodPayload'] = ResolversParentTypes['ApplicationAuthMethodPayload']> = ResolversObject<{
  authMethod?: Resolver<Maybe<ResolversTypes['ApplicationAuthMethod']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationAuthProtocolUrlsResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationAuthProtocolUrls'] = ResolversParentTypes['ApplicationAuthProtocolUrls']> = ResolversObject<{
  issuer?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  jwksUrl?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  providerCallbackUrls?: Resolver<Array<ResolversTypes['ApplicationAuthProviderCallbackUrl']>, ParentType, ContextType>;
  revocationUrl?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  tokenUrl?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationAuthProviderResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationAuthProvider'] = ResolversParentTypes['ApplicationAuthProvider']> = ResolversObject<{
  applicationId?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  callbackUrl?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  configured?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  enabled?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  maskedClientId?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  provider?: Resolver<ResolversTypes['ApplicationAuthProviderName'], ParentType, ContextType>;
  revision?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  scopes?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  supported?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  updatedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  updatedBy?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationAuthProviderCallbackUrlResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationAuthProviderCallbackUrl'] = ResolversParentTypes['ApplicationAuthProviderCallbackUrl']> = ResolversObject<{
  provider?: Resolver<ResolversTypes['ApplicationAuthProviderName'], ParentType, ContextType>;
  url?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationAuthProviderPayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationAuthProviderPayload'] = ResolversParentTypes['ApplicationAuthProviderPayload']> = ResolversObject<{
  provider?: Resolver<Maybe<ResolversTypes['ApplicationAuthProvider']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationAuthTrustedOriginResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationAuthTrustedOrigin'] = ResolversParentTypes['ApplicationAuthTrustedOrigin']> = ResolversObject<{
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  origin?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationAuthUpdatePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationAuthUpdatePayload'] = ResolversParentTypes['ApplicationAuthUpdatePayload']> = ResolversObject<{
  configuration?: Resolver<Maybe<ResolversTypes['ApplicationAuthConfiguration']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationConnectionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationConnection'] = ResolversParentTypes['ApplicationConnection']> = ResolversObject<{
  edges?: Resolver<Array<ResolversTypes['ApplicationEdge']>, ParentType, ContextType>;
  pageInfo?: Resolver<ResolversTypes['PageInfo'], ParentType, ContextType>;
  totalCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationCreatePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationCreatePayload'] = ResolversParentTypes['ApplicationCreatePayload']> = ResolversObject<{
  application?: Resolver<Maybe<ResolversTypes['Application']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationEdgeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationEdge'] = ResolversParentTypes['ApplicationEdge']> = ResolversObject<{
  cursor?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  node?: Resolver<ResolversTypes['Application'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationOAuthClientResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationOAuthClient'] = ResolversParentTypes['ApplicationOAuthClient']> = ResolversObject<{
  applicationId?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  archived?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  archivedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  clientId?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  clientType?: Resolver<ResolversTypes['ApplicationOAuthClientType'], ParentType, ContextType>;
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  createdBy?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  disabled?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  environment?: Resolver<ResolversTypes['ApplicationOAuthClientEnvironment'], ParentType, ContextType>;
  grantTypes?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  organizationId?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  protocolPolicyVersion?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  redirectUris?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  requirePkce?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  resources?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  responseTypes?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  revision?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  tokenEndpointAuthMethod?: Resolver<ResolversTypes['ApplicationOAuthTokenEndpointAuthMethod'], ParentType, ContextType>;
  updatedAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  updatedBy?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationOAuthClientConnectionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationOAuthClientConnection'] = ResolversParentTypes['ApplicationOAuthClientConnection']> = ResolversObject<{
  edges?: Resolver<Array<ResolversTypes['ApplicationOAuthClientEdge']>, ParentType, ContextType>;
  pageInfo?: Resolver<ResolversTypes['PageInfo'], ParentType, ContextType>;
  totalCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationOAuthClientEdgeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationOAuthClientEdge'] = ResolversParentTypes['ApplicationOAuthClientEdge']> = ResolversObject<{
  cursor?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  node?: Resolver<ResolversTypes['ApplicationOAuthClient'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationOAuthClientPayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationOAuthClientPayload'] = ResolversParentTypes['ApplicationOAuthClientPayload']> = ResolversObject<{
  client?: Resolver<Maybe<ResolversTypes['ApplicationOAuthClient']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationOAuthClientSecretRotatePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationOAuthClientSecretRotatePayload'] = ResolversParentTypes['ApplicationOAuthClientSecretRotatePayload']> = ResolversObject<{
  client?: Resolver<Maybe<ResolversTypes['ApplicationOAuthClient']>, ParentType, ContextType>;
  clientSecret?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationOperationResultResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationOperationResult'] = ResolversParentTypes['ApplicationOperationResult']> = ResolversObject<{
  applied?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  authMethod?: Resolver<Maybe<ResolversTypes['ApplicationAuthMethod']>, ParentType, ContextType>;
  clientSecret?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  configuration?: Resolver<Maybe<ResolversTypes['ApplicationAuthConfiguration']>, ParentType, ContextType>;
  entityId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  errors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  oauthClient?: Resolver<Maybe<ResolversTypes['ApplicationOAuthClient']>, ParentType, ContextType>;
  provider?: Resolver<Maybe<ResolversTypes['ApplicationAuthProvider']>, ParentType, ContextType>;
  revokedSessionCount?: Resolver<Maybe<ResolversTypes['Int']>, ParentType, ContextType>;
  type?: Resolver<ResolversTypes['ApplicationOperationType'], ParentType, ContextType>;
  unlinkedAccountId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  updatedBy?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  user?: Resolver<Maybe<ResolversTypes['ApplicationUser']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationUpdatePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationUpdatePayload'] = ResolversParentTypes['ApplicationUpdatePayload']> = ResolversObject<{
  application?: Resolver<Maybe<ResolversTypes['Application']>, ParentType, ContextType>;
  operationResults?: Resolver<Array<ResolversTypes['ApplicationOperationResult']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationUserResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationUser'] = ResolversParentTypes['ApplicationUser']> = ResolversObject<{
  applicationId?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  email?: Resolver<Maybe<ResolversTypes['Email']>, ParentType, ContextType>;
  emailVerified?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  firstName?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  imageUrl?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  lastName?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  linkedAccounts?: Resolver<Array<ResolversTypes['ApplicationUserLinkedAccount']>, ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  phoneNumber?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  phoneNumberVerified?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  security?: Resolver<ResolversTypes['ApplicationUserSecurityMetadata'], ParentType, ContextType>;
  status?: Resolver<ResolversTypes['ApplicationUserStatus'], ParentType, ContextType>;
  updatedAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationUserAccountUnlinkPayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationUserAccountUnlinkPayload'] = ResolversParentTypes['ApplicationUserAccountUnlinkPayload']> = ResolversObject<{
  unlinkedAccountId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  user?: Resolver<Maybe<ResolversTypes['ApplicationUser']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationUserConnectionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationUserConnection'] = ResolversParentTypes['ApplicationUserConnection']> = ResolversObject<{
  edges?: Resolver<Array<ResolversTypes['ApplicationUserEdge']>, ParentType, ContextType>;
  pageInfo?: Resolver<ResolversTypes['PageInfo'], ParentType, ContextType>;
  totalCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationUserEdgeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationUserEdge'] = ResolversParentTypes['ApplicationUserEdge']> = ResolversObject<{
  cursor?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  node?: Resolver<ResolversTypes['ApplicationUser'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationUserLinkedAccountResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationUserLinkedAccount'] = ResolversParentTypes['ApplicationUserLinkedAccount']> = ResolversObject<{
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  isOnlyLoginMethod?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  provider?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  updatedAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationUserPayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationUserPayload'] = ResolversParentTypes['ApplicationUserPayload']> = ResolversObject<{
  user?: Resolver<Maybe<ResolversTypes['ApplicationUser']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationUserSecurityMetadataResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationUserSecurityMetadata'] = ResolversParentTypes['ApplicationUserSecurityMetadata']> = ResolversObject<{
  activeSessionCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  hasPasswordLogin?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  linkedAccountCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ApplicationUserSessionsRevokeAllPayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ApplicationUserSessionsRevokeAllPayload'] = ResolversParentTypes['ApplicationUserSessionsRevokeAllPayload']> = ResolversObject<{
  revokedCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  user?: Resolver<Maybe<ResolversTypes['ApplicationUser']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AuthorizePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AuthorizePayload'] = ResolversParentTypes['AuthorizePayload']> = ResolversObject<{
  allowed?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  deniedReason?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export interface BigIntScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['BigInt'], any> {
  name: 'BigInt';
}

export interface CalendarDateScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['CalendarDate'], any> {
  name: 'CalendarDate';
}

export interface DateTimeScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['DateTime'], any> {
  name: 'DateTime';
}

export interface DecimalScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['Decimal'], any> {
  name: 'Decimal';
}

export interface EmailScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['Email'], any> {
  name: 'Email';
}

export type FileResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['File'] = ResolversParentTypes['File']> = ResolversObject<{
  __resolveReference?: ReferenceResolver<Maybe<ResolversTypes['File']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type GenericUserErrorResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['GenericUserError'] = ResolversParentTypes['GenericUserError']> = ResolversObject<{
  code?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  field?: Resolver<Maybe<Array<ResolversTypes['String']>>, ParentType, ContextType>;
  message?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export interface JsonScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['JSON'], any> {
  name: 'JSON';
}

export interface LocalDateTimeScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['LocalDateTime'], any> {
  name: 'LocalDateTime';
}

export type LocaleCodeResolvers = EnumResolverSignature<{ ak?: any, am?: any, ar?: any, as?: any, az?: any, be?: any, bg?: any, bm?: any, bn?: any, bo?: any, br?: any, bs?: any, ca?: any, ce?: any, ckb?: any, cs?: any, cy?: any, da?: any, de?: any, dz?: any, ee?: any, el?: any, en?: any, eo?: any, es?: any, et?: any, eu?: any, fa?: any, ff?: any, fi?: any, fil?: any, fo?: any, fr?: any, fy?: any, ga?: any, gd?: any, gl?: any, gu?: any, gv?: any, ha?: any, he?: any, hi?: any, hr?: any, hu?: any, hy?: any, ia?: any, id?: any, ig?: any, ii?: any, is?: any, it?: any, ja?: any, jv?: any, ka?: any, ki?: any, kk?: any, kl?: any, km?: any, kn?: any, ko?: any, ks?: any, ku?: any, kw?: any, ky?: any, lb?: any, lg?: any, ln?: any, lo?: any, lt?: any, lu?: any, lv?: any, mg?: any, mi?: any, mk?: any, ml?: any, mn?: any, mr?: any, ms?: any, mt?: any, my?: any, nb?: any, nd?: any, ne?: any, nl?: any, nn?: any, no?: any, om?: any, or?: any, os?: any, pa?: any, pl?: any, ps?: any, pt_BR?: any, pt_PT?: any, qu?: any, rm?: any, rn?: any, ro?: any, ru?: any, rw?: any, sa?: any, sc?: any, sd?: any, se?: any, sg?: any, si?: any, sk?: any, sl?: any, sn?: any, so?: any, sq?: any, sr?: any, su?: any, sv?: any, sw?: any, ta?: any, te?: any, tg?: any, th?: any, ti?: any, tk?: any, to?: any, tr?: any, tt?: any, ug?: any, uk?: any, ur?: any, uz?: any, vi?: any, wo?: any, xh?: any, yi?: any, yo?: any, zh_CN?: any, zh_TW?: any, zu?: any }, ResolversTypes['LocaleCode']>;

export type MemberResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Member'] = ResolversParentTypes['Member']> = ResolversObject<{
  __resolveReference?: ReferenceResolver<Maybe<ResolversTypes['Member']>, { __typename: 'Member' } & GraphQLRecursivePick<ParentType, {"id":true}>, ContextType>;
  grantedAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  grantedBy?: Resolver<Maybe<ResolversTypes['User']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  isOwner?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  role?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  user?: Resolver<ResolversTypes['User'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type MembershipResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Membership'] = ResolversParentTypes['Membership']> = ResolversObject<{
  __resolveReference?: ReferenceResolver<Maybe<ResolversTypes['Membership']>, { __typename: 'Membership' } & GraphQLRecursivePick<ParentType, {"domain":true,"organizationId":true}>, ContextType>;
  availableResources?: Resolver<Maybe<Array<ResolversTypes['ResourceDefinition']>>, ParentType, ContextType>;
  domain?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  members?: Resolver<Array<ResolversTypes['Member']>, ParentType, ContextType>;
  organizationId?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  roles?: Resolver<Array<ResolversTypes['Role']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type MutationResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Mutation'] = ResolversParentTypes['Mutation']> = ResolversObject<{
  applicationCreate?: Resolver<ResolversTypes['ApplicationCreatePayload'], ParentType, ContextType, RequireFields<MutationApplicationCreateArgs, 'input'>>;
  applicationUpdate?: Resolver<ResolversTypes['ApplicationUpdatePayload'], ParentType, ContextType, RequireFields<MutationApplicationUpdateArgs, 'applicationId' | 'operations' | 'organizationId'>>;
  organizationCreate?: Resolver<ResolversTypes['OrganizationCreatePayload'], ParentType, ContextType, RequireFields<MutationOrganizationCreateArgs, 'input'>>;
  organizationDelete?: Resolver<ResolversTypes['OrganizationDeletePayload'], ParentType, ContextType, RequireFields<MutationOrganizationDeleteArgs, 'commandKey' | 'handle' | 'organizationId'>>;
  organizationUpdate?: Resolver<ResolversTypes['OrganizationUpdatePayload'], ParentType, ContextType, RequireFields<MutationOrganizationUpdateArgs, 'operations' | 'organizationId'>>;
  projectCreate?: Resolver<ResolversTypes['ProjectCreatePayload'], ParentType, ContextType, RequireFields<MutationProjectCreateArgs, 'input'>>;
  projectDelete?: Resolver<ResolversTypes['ProjectDeletePayload'], ParentType, ContextType, RequireFields<MutationProjectDeleteArgs, 'commandKey' | 'projectId'>>;
  projectUpdate?: Resolver<ResolversTypes['ProjectUpdatePayload'], ParentType, ContextType, RequireFields<MutationProjectUpdateArgs, 'operations' | 'projectId'>>;
  proposeOwnership?: Resolver<ResolversTypes['OwnershipProposalPayload'], ParentType, ContextType, RequireFields<MutationProposeOwnershipArgs, 'commandKey' | 'organizationId' | 'recipientId'>>;
  userUpdate?: Resolver<ResolversTypes['UserUpdatePayload'], ParentType, ContextType, RequireFields<MutationUserUpdateArgs, 'operations'>>;
}>;

export type NodeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Node'] = ResolversParentTypes['Node']> = ResolversObject<{
  __resolveType: TypeResolveFn<'Application' | 'ApplicationOAuthClient' | 'ApplicationUser' | 'ApplicationUserLinkedAccount' | 'Organization' | 'Project', ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
}>;

export type OrganizationResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Organization'] = ResolversParentTypes['Organization']> = ResolversObject<{
  __resolveReference?: ReferenceResolver<Maybe<ResolversTypes['Organization']>, { __typename: 'Organization' } & GraphQLRecursivePick<ParentType, {"id":true}>, ContextType>;
  application?: Resolver<Maybe<ResolversTypes['Application']>, ParentType, ContextType, RequireFields<OrganizationApplicationArgs, 'id'>>;
  applications?: Resolver<ResolversTypes['ApplicationConnection'], ParentType, ContextType, Partial<OrganizationApplicationsArgs>>;
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  displayName?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  logo?: Resolver<Maybe<ResolversTypes['File']>, ParentType, ContextType>;
  members?: Resolver<ResolversTypes['OrganizationMemberConnection'], ParentType, ContextType, Partial<OrganizationMembersArgs>>;
  membership?: Resolver<ResolversTypes['Membership'], ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  updatedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type OrganizationConnectionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['OrganizationConnection'] = ResolversParentTypes['OrganizationConnection']> = ResolversObject<{
  edges?: Resolver<Array<ResolversTypes['OrganizationEdge']>, ParentType, ContextType>;
  pageInfo?: Resolver<ResolversTypes['PageInfo'], ParentType, ContextType>;
  totalCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type OrganizationCreatePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['OrganizationCreatePayload'] = ResolversParentTypes['OrganizationCreatePayload']> = ResolversObject<{
  organization?: Resolver<Maybe<ResolversTypes['Organization']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type OrganizationDeletePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['OrganizationDeletePayload'] = ResolversParentTypes['OrganizationDeletePayload']> = ResolversObject<{
  cutoffAt?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  lifecycleGeneration?: Resolver<Maybe<ResolversTypes['Int']>, ParentType, ContextType>;
  organizationId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  purgeDeadlineAt?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  requestId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  state?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type OrganizationEdgeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['OrganizationEdge'] = ResolversParentTypes['OrganizationEdge']> = ResolversObject<{
  cursor?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  node?: Resolver<ResolversTypes['Organization'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type OrganizationMemberResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['OrganizationMember'] = ResolversParentTypes['OrganizationMember']> = ResolversObject<{
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  isOwner?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  user?: Resolver<ResolversTypes['User'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type OrganizationMemberConnectionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['OrganizationMemberConnection'] = ResolversParentTypes['OrganizationMemberConnection']> = ResolversObject<{
  edges?: Resolver<Array<ResolversTypes['OrganizationMemberEdge']>, ParentType, ContextType>;
  pageInfo?: Resolver<ResolversTypes['PageInfo'], ParentType, ContextType>;
  totalCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type OrganizationMemberEdgeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['OrganizationMemberEdge'] = ResolversParentTypes['OrganizationMemberEdge']> = ResolversObject<{
  cursor?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  node?: Resolver<ResolversTypes['OrganizationMember'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type OrganizationOperationResultResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['OrganizationOperationResult'] = ResolversParentTypes['OrganizationOperationResult']> = ResolversObject<{
  applied?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  entityId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  errors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  member?: Resolver<Maybe<ResolversTypes['Member']>, ParentType, ContextType>;
  position?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  role?: Resolver<Maybe<ResolversTypes['Role']>, ParentType, ContextType>;
  type?: Resolver<ResolversTypes['OrganizationOperationType'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type OrganizationUpdatePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['OrganizationUpdatePayload'] = ResolversParentTypes['OrganizationUpdatePayload']> = ResolversObject<{
  operationResults?: Resolver<Array<ResolversTypes['OrganizationOperationResult']>, ParentType, ContextType>;
  organization?: Resolver<Maybe<ResolversTypes['Organization']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type OwnershipOfferResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['OwnershipOffer'] = ResolversParentTypes['OwnershipOffer']> = ResolversObject<{
  displayName?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  handle?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  kind?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type OwnershipProposalPayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['OwnershipProposalPayload'] = ResolversParentTypes['OwnershipProposalPayload']> = ResolversObject<{
  proposalId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type PageInfoResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['PageInfo'] = ResolversParentTypes['PageInfo']> = ResolversObject<{
  endCursor?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  hasNextPage?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  hasPreviousPage?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  startCursor?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ProjectResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Project'] = ResolversParentTypes['Project']> = ResolversObject<{
  __resolveReference?: ReferenceResolver<Maybe<ResolversTypes['Project']>, { __typename: 'Project' } & GraphQLRecursivePick<ParentType, {"id":true}>, ContextType>;
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  displayName?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  membership?: Resolver<ResolversTypes['Membership'], ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  organization?: Resolver<Maybe<ResolversTypes['Organization']>, ParentType, ContextType>;
  status?: Resolver<ResolversTypes['ProjectStatus'], ParentType, ContextType>;
  updatedAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ProjectConnectionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ProjectConnection'] = ResolversParentTypes['ProjectConnection']> = ResolversObject<{
  edges?: Resolver<Array<ResolversTypes['ProjectEdge']>, ParentType, ContextType>;
  pageInfo?: Resolver<ResolversTypes['PageInfo'], ParentType, ContextType>;
  totalCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ProjectCreatePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ProjectCreatePayload'] = ResolversParentTypes['ProjectCreatePayload']> = ResolversObject<{
  project?: Resolver<Maybe<ResolversTypes['Project']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ProjectDeletePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ProjectDeletePayload'] = ResolversParentTypes['ProjectDeletePayload']> = ResolversObject<{
  cutoffAt?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  lifecycleGeneration?: Resolver<Maybe<ResolversTypes['Int']>, ParentType, ContextType>;
  projectId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  purgeDeadlineAt?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  requestId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  state?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ProjectEdgeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ProjectEdge'] = ResolversParentTypes['ProjectEdge']> = ResolversObject<{
  cursor?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  node?: Resolver<ResolversTypes['Project'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ProjectUpdateOperationResultResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ProjectUpdateOperationResult'] = ResolversParentTypes['ProjectUpdateOperationResult']> = ResolversObject<{
  applied?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  entityId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  errors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  type?: Resolver<ResolversTypes['ProjectUpdateOperationType'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ProjectUpdatePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ProjectUpdatePayload'] = ResolversParentTypes['ProjectUpdatePayload']> = ResolversObject<{
  operationResults?: Resolver<Array<ResolversTypes['ProjectUpdateOperationResult']>, ParentType, ContextType>;
  project?: Resolver<Maybe<ResolversTypes['Project']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type QueryResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Query'] = ResolversParentTypes['Query']> = ResolversObject<{
  authorizationCheck?: Resolver<ResolversTypes['AuthorizePayload'], ParentType, ContextType, RequireFields<QueryAuthorizationCheckArgs, 'input'>>;
  currentProject?: Resolver<Maybe<ResolversTypes['Project']>, ParentType, ContextType>;
  currentUser?: Resolver<Maybe<ResolversTypes['User']>, ParentType, ContextType>;
  organization?: Resolver<Maybe<ResolversTypes['Organization']>, ParentType, ContextType, RequireFields<QueryOrganizationArgs, 'by'>>;
  organizations?: Resolver<ResolversTypes['OrganizationConnection'], ParentType, ContextType, Partial<QueryOrganizationsArgs>>;
  ownershipOffers?: Resolver<Array<ResolversTypes['OwnershipOffer']>, ParentType, ContextType>;
  projects?: Resolver<ResolversTypes['ProjectConnection'], ParentType, ContextType, RequireFields<QueryProjectsArgs, 'organizationId'>>;
  tenantInstance?: Resolver<Maybe<ResolversTypes['TenantInstance']>, ParentType, ContextType>;
}>;

export type ResourceDefinitionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ResourceDefinition'] = ResolversParentTypes['ResourceDefinition']> = ResolversObject<{
  actions?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  description?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  displayName?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ResourceManagementResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ResourceManagement'] = ResolversParentTypes['ResourceManagement']> = ResolversObject<{
  linkedOwnerId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  linkedOwnerType?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  linkedService?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  mode?: Resolver<ResolversTypes['ResourceManagementMode'], ParentType, ContextType>;
  mutableFromOrganizationAdmin?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type RoleResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Role'] = ResolversParentTypes['Role']> = ResolversObject<{
  __resolveReference?: ReferenceResolver<Maybe<ResolversTypes['Role']>, { __typename: 'Role' } & GraphQLRecursivePick<ParentType, {"id":true}>, ContextType>;
  createdAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  description?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  displayName?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  domain?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  isSystem?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  permissions?: Resolver<Array<ResolversTypes['RolePermission']>, ParentType, ContextType>;
  updatedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type RolePermissionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['RolePermission'] = ResolversParentTypes['RolePermission']> = ResolversObject<{
  actions?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  resource?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type TenantInstanceResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['TenantInstance'] = ResolversParentTypes['TenantInstance']> = ResolversObject<{
  banner?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  defaultLocale?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  maintenance?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  registration?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export interface UrlScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['URL'], any> {
  name: 'URL';
}

export type UserResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['User'] = ResolversParentTypes['User']> = ResolversObject<{
  __resolveReference?: ReferenceResolver<Maybe<ResolversTypes['User']>, { __typename: 'User' } & GraphQLRecursivePick<ParentType, {"id":true}>, ContextType>;
  avatar?: Resolver<Maybe<ResolversTypes['File']>, ParentType, ContextType>;
  createdAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  email?: Resolver<ResolversTypes['Email'], ParentType, ContextType>;
  emailVerified?: Resolver<Maybe<ResolversTypes['Boolean']>, ParentType, ContextType>;
  firstName?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  isDeleted?: Resolver<Maybe<ResolversTypes['Boolean']>, ParentType, ContextType>;
  isForbidden?: Resolver<Maybe<ResolversTypes['Boolean']>, ParentType, ContextType>;
  isProfileComplete?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  lastName?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  locale?: Resolver<Maybe<ResolversTypes['LocaleCode']>, ParentType, ContextType>;
  updatedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type UserErrorResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['UserError'] = ResolversParentTypes['UserError']> = ResolversObject<{
  __resolveType: TypeResolveFn<'GenericUserError', ParentType, ContextType>;
  code?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  field?: Resolver<Maybe<Array<ResolversTypes['String']>>, ParentType, ContextType>;
  message?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
}>;

export type UserOperationResultResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['UserOperationResult'] = ResolversParentTypes['UserOperationResult']> = ResolversObject<{
  applied?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  entityId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  errors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  type?: Resolver<ResolversTypes['UserOperationType'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type UserUpdatePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['UserUpdatePayload'] = ResolversParentTypes['UserUpdatePayload']> = ResolversObject<{
  operationResults?: Resolver<Array<ResolversTypes['UserOperationResult']>, ParentType, ContextType>;
  user?: Resolver<Maybe<ResolversTypes['User']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type Resolvers<ContextType = ServiceContext> = ResolversObject<{
  Application?: ApplicationResolvers<ContextType>;
  ApplicationArchivePayload?: ApplicationArchivePayloadResolvers<ContextType>;
  ApplicationAuthConfiguration?: ApplicationAuthConfigurationResolvers<ContextType>;
  ApplicationAuthEmailDeliveryConfiguration?: ApplicationAuthEmailDeliveryConfigurationResolvers<ContextType>;
  ApplicationAuthMethod?: ApplicationAuthMethodResolvers<ContextType>;
  ApplicationAuthMethodId?: GraphQLScalarType;
  ApplicationAuthMethodPayload?: ApplicationAuthMethodPayloadResolvers<ContextType>;
  ApplicationAuthProtocolUrls?: ApplicationAuthProtocolUrlsResolvers<ContextType>;
  ApplicationAuthProvider?: ApplicationAuthProviderResolvers<ContextType>;
  ApplicationAuthProviderCallbackUrl?: ApplicationAuthProviderCallbackUrlResolvers<ContextType>;
  ApplicationAuthProviderPayload?: ApplicationAuthProviderPayloadResolvers<ContextType>;
  ApplicationAuthTrustedOrigin?: ApplicationAuthTrustedOriginResolvers<ContextType>;
  ApplicationAuthUpdatePayload?: ApplicationAuthUpdatePayloadResolvers<ContextType>;
  ApplicationConnection?: ApplicationConnectionResolvers<ContextType>;
  ApplicationCreatePayload?: ApplicationCreatePayloadResolvers<ContextType>;
  ApplicationEdge?: ApplicationEdgeResolvers<ContextType>;
  ApplicationOAuthClient?: ApplicationOAuthClientResolvers<ContextType>;
  ApplicationOAuthClientConnection?: ApplicationOAuthClientConnectionResolvers<ContextType>;
  ApplicationOAuthClientEdge?: ApplicationOAuthClientEdgeResolvers<ContextType>;
  ApplicationOAuthClientPayload?: ApplicationOAuthClientPayloadResolvers<ContextType>;
  ApplicationOAuthClientSecretRotatePayload?: ApplicationOAuthClientSecretRotatePayloadResolvers<ContextType>;
  ApplicationOperationResult?: ApplicationOperationResultResolvers<ContextType>;
  ApplicationUpdatePayload?: ApplicationUpdatePayloadResolvers<ContextType>;
  ApplicationUser?: ApplicationUserResolvers<ContextType>;
  ApplicationUserAccountUnlinkPayload?: ApplicationUserAccountUnlinkPayloadResolvers<ContextType>;
  ApplicationUserConnection?: ApplicationUserConnectionResolvers<ContextType>;
  ApplicationUserEdge?: ApplicationUserEdgeResolvers<ContextType>;
  ApplicationUserLinkedAccount?: ApplicationUserLinkedAccountResolvers<ContextType>;
  ApplicationUserPayload?: ApplicationUserPayloadResolvers<ContextType>;
  ApplicationUserSecurityMetadata?: ApplicationUserSecurityMetadataResolvers<ContextType>;
  ApplicationUserSessionsRevokeAllPayload?: ApplicationUserSessionsRevokeAllPayloadResolvers<ContextType>;
  AuthorizePayload?: AuthorizePayloadResolvers<ContextType>;
  BigInt?: GraphQLScalarType;
  CalendarDate?: GraphQLScalarType;
  DateTime?: GraphQLScalarType;
  Decimal?: GraphQLScalarType;
  Email?: GraphQLScalarType;
  File?: FileResolvers<ContextType>;
  GenericUserError?: GenericUserErrorResolvers<ContextType>;
  JSON?: GraphQLScalarType;
  LocalDateTime?: GraphQLScalarType;
  LocaleCode?: LocaleCodeResolvers;
  Member?: MemberResolvers<ContextType>;
  Membership?: MembershipResolvers<ContextType>;
  Mutation?: MutationResolvers<ContextType>;
  Node?: NodeResolvers<ContextType>;
  Organization?: OrganizationResolvers<ContextType>;
  OrganizationConnection?: OrganizationConnectionResolvers<ContextType>;
  OrganizationCreatePayload?: OrganizationCreatePayloadResolvers<ContextType>;
  OrganizationDeletePayload?: OrganizationDeletePayloadResolvers<ContextType>;
  OrganizationEdge?: OrganizationEdgeResolvers<ContextType>;
  OrganizationMember?: OrganizationMemberResolvers<ContextType>;
  OrganizationMemberConnection?: OrganizationMemberConnectionResolvers<ContextType>;
  OrganizationMemberEdge?: OrganizationMemberEdgeResolvers<ContextType>;
  OrganizationOperationResult?: OrganizationOperationResultResolvers<ContextType>;
  OrganizationUpdatePayload?: OrganizationUpdatePayloadResolvers<ContextType>;
  OwnershipOffer?: OwnershipOfferResolvers<ContextType>;
  OwnershipProposalPayload?: OwnershipProposalPayloadResolvers<ContextType>;
  PageInfo?: PageInfoResolvers<ContextType>;
  Project?: ProjectResolvers<ContextType>;
  ProjectConnection?: ProjectConnectionResolvers<ContextType>;
  ProjectCreatePayload?: ProjectCreatePayloadResolvers<ContextType>;
  ProjectDeletePayload?: ProjectDeletePayloadResolvers<ContextType>;
  ProjectEdge?: ProjectEdgeResolvers<ContextType>;
  ProjectUpdateOperationResult?: ProjectUpdateOperationResultResolvers<ContextType>;
  ProjectUpdatePayload?: ProjectUpdatePayloadResolvers<ContextType>;
  Query?: QueryResolvers<ContextType>;
  ResourceDefinition?: ResourceDefinitionResolvers<ContextType>;
  ResourceManagement?: ResourceManagementResolvers<ContextType>;
  Role?: RoleResolvers<ContextType>;
  RolePermission?: RolePermissionResolvers<ContextType>;
  TenantInstance?: TenantInstanceResolvers<ContextType>;
  URL?: GraphQLScalarType;
  User?: UserResolvers<ContextType>;
  UserError?: UserErrorResolvers<ContextType>;
  UserOperationResult?: UserOperationResultResolvers<ContextType>;
  UserUpdatePayload?: UserUpdatePayloadResolvers<ContextType>;
}>;

