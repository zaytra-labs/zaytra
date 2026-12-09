export const APPLICATION_AUTH_SMS_PROVIDER_AVAILABILITY_PORT = Symbol.for(
  "zaytra.iam.application-auth-sms-provider-availability-port",
);

export interface ApplicationAuthSmsProviderAvailabilityPort {
  isConfiguredForApplication(applicationId: string): Promise<boolean>;
}
