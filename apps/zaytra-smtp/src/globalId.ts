import { registerGlobalIdTypes } from "@zaytra/graphql-global-id";

declare module "@zaytra/graphql-global-id" {
  interface GlobalIdTypeRegistry {
    SmtpConnection: true;
  }
}

/** Global ID type of an SMTP connection; owned by this App, not by the platform enum. */
export const SMTP_CONNECTION_GLOBAL_ID_TYPE = "SmtpConnection" as const;

// Permanent wire code. Never renumber or reuse it.
registerGlobalIdTypes({ [SMTP_CONNECTION_GLOBAL_ID_TYPE]: 1100 });
