import { GlobalIdEntity } from "@zaytra/graphql-global-id";

/**
 * Global ID type of an SMTP connection. The App ships with the platform, so its type and code are
 * part of the platform table and do not take a code from the range of project services and Apps.
 */
export const SMTP_CONNECTION_GLOBAL_ID_TYPE = GlobalIdEntity.SmtpConnection;
