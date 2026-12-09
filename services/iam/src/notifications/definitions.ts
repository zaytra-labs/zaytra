import type { NotificationDefinitionDeclaration } from "@zaytra/service-config";

/** Notification definitions IAM contributes for application realm authentication. */
export const IAM_NOTIFICATION_KEYS = {
  emailVerification: "iam.auth.email_verification",
  loginCode: "iam.auth.login_code",
  passwordReset: "iam.auth.password_reset",
} as const;

export type IamNotificationKey = (typeof IAM_NOTIFICATION_KEYS)[keyof typeof IAM_NOTIFICATION_KEYS];

/** Authentication secrets expire quickly, so their snapshots and rendered content do too. */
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
      { path: "authentication.url", type: "URL", required: true, description, example },
    ],
    templates: [
      {
        channel: "EMAIL",
        locale: "en",
        subject: `${subject} — {{project.displayName}}`,
        body: `<p>${action} {{project.displayName}}: <a href="{{authentication.url}}">{{authentication.url}}</a></p>`,
        plainText: `${action} {{project.displayName}}: {{authentication.url}}`,
      },
      {
        channel: "SMS",
        locale: "en",
        body: `${action} {{project.displayName}}: {{authentication.url}}`,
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
    "Application email verification URL",
    "https://example.com/auth/verify-email?token=sample",
  ),
  {
    key: IAM_NOTIFICATION_KEYS.loginCode,
    title: "Sign-in code",
    audience: "USER",
    optional: false,
    variables: [
      applicationVariable,
      {
        path: "authentication.otp",
        type: "STRING",
        required: true,
        description: "Six-digit application sign-in code",
        example: "482915",
      },
    ],
    templates: [
      {
        channel: "EMAIL",
        locale: "en",
        subject: "Your sign-in code — {{project.displayName}}",
        body: "<p>Your sign-in code for {{project.displayName}} is <strong>{{authentication.otp}}</strong>.</p>",
        plainText: "Your sign-in code for {{project.displayName}} is {{authentication.otp}}.",
      },
      {
        channel: "SMS",
        locale: "en",
        body: "{{authentication.otp}} is your sign-in code for {{project.displayName}}.",
      },
    ],
    retention: AUTHENTICATION_RETENTION,
  },
  linkDefinition(
    IAM_NOTIFICATION_KEYS.passwordReset,
    "Password reset",
    "Reset your password",
    "Reset your password for",
    "Application password reset URL",
    "https://example.com/auth/reset-password?token=sample",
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
