import { z } from "zod";
import { credentialPasswordSchema, emailSchema } from "./common.schema";

/**
 * Sign-in form validation schema.
 */
export const signInSchema = z.object({
  email: emailSchema,
  password: credentialPasswordSchema,
  rememberMe: z.boolean(),
});

/**
 * Type for sign-in form values.
 */
export type SignInFormValues = z.infer<typeof signInSchema>;
