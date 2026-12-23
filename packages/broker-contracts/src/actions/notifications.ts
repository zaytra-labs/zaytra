/**
 * Contracts for the notifications bounded context.
 */

/**
 * Definition key prefixed by the owning service, for example `iam.auth.login_code`. Services
 * declare definitions in `contributions.notificationDefinitions` of their runtime declaration.
 */
export type NotificationDefinitionKey = string;

export type NotificationChannel = "EMAIL" | "SMS";

export type NotificationAudience = "USER" | "STAFF";
export type NotificationPurpose = "BUSINESS" | "TEST";

export interface NotificationRecipientSnapshot {
  recipientId?: string;
  userId?: string;
  email?: string;
  phone?: string;
  locale?: string;
  name?: string;
}

export interface NotificationSnapshot<TData = Record<string, unknown>> {
  projectId: string;
  locale?: string;
  recipients?: readonly NotificationRecipientSnapshot[];
  /** Domain data the definition declares, without `project`; Notifications attaches it. */
  data: TData;
}

/**
 * Variable types of the notification data contract. `DATE` is an ISO-8601 instant, `URL` an
 * absolute http(s) URL, `EMAIL` an email address and `PHONE` an E.164 phone number.
 */
export type NotificationTemplateVariableType =
  "STRING" | "NUMBER" | "DATE" | "URL" | "EMAIL" | "PHONE" | "BOOLEAN" | "ARRAY";

export interface NotificationTemplateVariable {
  path: string;
  type: NotificationTemplateVariableType;
  required: boolean;
  description: string;
  children?: readonly NotificationTemplateVariable[];
}

export interface NotificationDefinitionMetadata {
  key: NotificationDefinitionKey;
  audience: NotificationAudience;
  optional: boolean;
  enabled: boolean;
  allowedChannels: readonly NotificationChannel[];
  defaultChannels: readonly NotificationChannel[];
  activeChannels: readonly NotificationChannel[];
  variables: readonly NotificationTemplateVariable[];
}

/**
 * Enqueues a definition the calling service owns. `data` holds exactly the variables the definition
 * declares, without `project`: Notifications loads the project identity and attaches the `project`
 * envelope itself.
 */
export interface EnqueueNotificationParams {
  protectedContent?: ProtectedNotificationContent;
  key: NotificationDefinitionKey;
  projectId: string;
  organizationId: string;
  recipients?: readonly NotificationRecipientSnapshot[];
  locale?: string;
  data: Record<string, unknown>;
  idempotencyKey: string;
  subject?: { type: string; id: string };
  correlationId?: string;
  /** Restricts delivery to these allowed channels instead of the project channel settings. */
  channels?: readonly NotificationChannel[];
}

export interface EnqueueNotificationResult {
  workflowId: string;
  accepted: true;
}

export interface NotificationDeliveryInputBase {
  deliveryId: string;
  /**
   * Stable for every attempt of one delivery through one provider installation. A provider that
   * supports idempotent sends passes it on; the SMTP App derives the `Message-ID` from it.
   */
  idempotencyKey: string;
  projectId: string;
  notificationKey: NotificationDefinitionKey;
  correlationId: string;
  metadata: {
    protectedContent?: ProtectedNotificationContent;
    eventId?: string;
    templateRevision?: number;
    locale?: string;
  };
}

export interface EmailDeliveryInput extends NotificationDeliveryInputBase {
  channel: "EMAIL";
  to: ReadonlyArray<{ email: string; name?: string }>;
  from?: { email: string; name?: string };
  replyTo?: string;
  subject: string;
  html?: string;
  text: string;
  headers?: Record<string, string>;
}

export interface SmsDeliveryInput extends NotificationDeliveryInputBase {
  channel: "SMS";
  to: string;
  from?: string;
  text: string;
  encoding: "GSM_7" | "UCS_2";
  segmentCount: number;
}

export type NotificationDeliveryInput = EmailDeliveryInput | SmsDeliveryInput;

export interface NotificationDeliveryReceipt {
  state: "ACCEPTED" | "DELIVERED" | "REJECTED" | "UNKNOWN" | "UNSUPPORTED";
  providerCode: string;
  providerMessageId?: string;
  acceptedAt?: string;
  deliveredAt?: string;
  responseCode?: string;
  retryAfterMs?: number;
}

export interface NotificationProviderCapabilities {
  channels: readonly NotificationChannel[];
}

/** Sends the definition's sample data to the entered recipient, staff definitions included. */
export interface SendTestNotificationParams {
  projectId: string;
  organizationId: string;
  channel: NotificationChannel;
  recipient: NotificationRecipientSnapshot;
  key: NotificationDefinitionKey;
  locale?: string;
  idempotencyKey: string;
}

/** Renders the definition's sample data with the real `project` envelope of the project. */
export interface PreviewNotificationParams {
  projectId: string;
  organizationId: string;
  key: NotificationDefinitionKey;
  channel: NotificationChannel;
  locale?: string;
  subjectTemplate?: string;
  bodyTemplate?: string;
  plainTextTemplate?: string;
}

export interface PreviewNotificationResult {
  subject?: string;
  html?: string;
  text: string;
  locale: string;
  warnings: string[];
  sms?: { encoding: "GSM_7" | "UCS_2"; segmentCount: number; length: number };
}

export interface GetNotificationDefinitionParams {
  projectId: string;
  organizationId: string;
  key: NotificationDefinitionKey;
}

export interface GetNotificationTemplateParams {
  projectId: string;
  organizationId: string;
  key: NotificationDefinitionKey;
  channel: NotificationChannel;
  locale: string;
}

export interface GetNotificationDeliveryParams {
  projectId: string;
  organizationId: string;
  deliveryId: string;
}

export interface ListNotificationDeliveryAttemptsParams {
  projectId: string;
  organizationId: string;
  deliveryId: string;
}

/** A locator for a time-limited value. It conveys no authority to read it. */
export interface ProtectedNotificationContent {
  reference: string;
  realmId: string;
  applicationId: string;
  purpose: "verify" | "change" | "recovery" | "email_otp" | "phone_otp";
  expiresAt: string;
}

export interface NotificationContentBinding extends ProtectedNotificationContent {
  projectId: string;
  organizationId: string;
  deliveryId: string;
  notificationKey: string;
  recipient: string;
  channel: NotificationChannel;
}

/** Only an active provider invocation receives a response sealed to its ephemeral public key. */
export interface SealNotificationContent extends NotificationContentBinding {
  installationId: string;
  publicKey: { kty: "EC"; crv: "P-256"; x: string; y: string };
}
