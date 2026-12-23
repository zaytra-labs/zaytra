import type { NotificationDefinitionDeclaration } from "@zaytra/service-config";

/** Notification definitions IAM contributes for application realm authentication. */
export const IAM_NOTIFICATION_KEYS = {
  emailVerification: "iam.auth.email_verification",
  loginCode: "iam.auth.login_code",
  passwordReset: "iam.auth.password_reset",
} as const;

export type IamNotificationKey = (typeof IAM_NOTIFICATION_KEYS)[keyof typeof IAM_NOTIFICATION_KEYS];

/** Only references are rendered. IAM deletes their protected values independently. */
const AUTHENTICATION_RETENTION = { snapshotDays: 7, renderedContentHours: 1 } as const;

const applicationVariable = {
  path: "application.id",
  type: "STRING",
  required: true,
  description: "Application authentication realm identifier",
  example: "0192f6c4-7d1e-7a4b-9c3d-5e6f7a8b9c0d",
} as const;

function linkDefinition(
  key: IamNotificationKey,
  title: string,
  subject: string,
  action: string,
  description: string,
  example: string,
): NotificationDefinitionDeclaration {
  return {
    key,
    title,
    audience: "USER",
    optional: false,
    variables: [
      applicationVariable,
      { path: "authentication.reference", type: "URL", required: true, description, example },
    ],
    templates: [
      {
        channel: "EMAIL",
        locale: "en",
        subject: `${subject} — {{project.displayName}}`,
        body: `<p>${action} {{project.displayName}}: <a href="{{authentication.reference}}">{{authentication.reference}}</a></p>`,
        plainText: `${action} {{project.displayName}}: {{authentication.reference}}`,
      },
      {
        channel: "SMS",
        locale: "en",
        body: `${action} {{project.displayName}}: {{authentication.reference}}`,
      },
    ],
    retention: AUTHENTICATION_RETENTION,
  };
}

export const IAM_NOTIFICATION_DEFINITIONS: readonly NotificationDefinitionDeclaration[] = [
  linkDefinition(
    IAM_NOTIFICATION_KEYS.emailVerification,
    "Email verification",
    "Verify your email",
    "Verify your email for",
    "Protected email verification reference",
    "https://delivery.invalid/0192f6c4-7d1e-7a4b-9c3d-5e6f7a8b9c0d",
  ),
  {
    key: IAM_NOTIFICATION_KEYS.loginCode,
    title: "Sign-in code",
    audience: "USER",
    optional: false,
    variables: [
      applicationVariable,
      {
        path: "authentication.reference",
        type: "STRING",
        required: true,
        description: "Protected sign-in code reference",
        example: "0192f6c4-7d1e-7a4b-9c3d-5e6f7a8b9c0d",
      },
    ],
    templates: [
      {
        channel: "EMAIL",
        locale: "en",
        subject: "Your sign-in code — {{project.displayName}}",
        body: "<p>Your sign-in code for {{project.displayName}} is <strong>{{authentication.reference}}</strong>.</p>",
        plainText: "Your sign-in code for {{project.displayName}} is {{authentication.reference}}.",
      },
      {
        channel: "SMS",
        locale: "en",
        body: "{{authentication.reference}} is your sign-in code for {{project.displayName}}.",
      },
    ],
    retention: AUTHENTICATION_RETENTION,
  },
  linkDefinition(
    IAM_NOTIFICATION_KEYS.passwordReset,
    "Password reset",
    "Reset your password",
    "Reset your password for",
    "Protected password reset reference",
    "https://delivery.invalid/0192f6c4-7d1e-7a4b-9c3d-5e6f7a8b9c0d",
  ),
];

/**
 * Delivery profile transport that sends realm messages through Notifications. Its sender identity
 * is the ID of the project whose notification settings, templates and providers send the message.
 */
export const NOTIFICATIONS_TRANSPORT_PROFILE = "notifications";

/** Template IDs a `notifications` delivery profile must reference, by email purpose. */
export const NOTIFICATIONS_EMAIL_TEMPLATE_IDS = {
  emailVerificationTemplateId: IAM_NOTIFICATION_KEYS.emailVerification,
  passwordResetTemplateId: IAM_NOTIFICATION_KEYS.passwordReset,
  emailOtpSignInTemplateId: IAM_NOTIFICATION_KEYS.loginCode,
} as const;
