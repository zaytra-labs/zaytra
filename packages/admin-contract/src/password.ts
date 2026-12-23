/** Platform password limits shared by IAM and the Admin forms. */
export const PLATFORM_PASSWORD_POLICY = Object.freeze({ minLength: 8, maxLength: 128 });

/** A presented credential can predate today's new-password policy. */
export const CREDENTIAL_PASSWORD_POLICY = Object.freeze({ minLength: 1, maxLength: 128 });
