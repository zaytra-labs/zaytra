"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useToast } from "zaytra/admin";
import { SignUpForm } from "./components/sign-up-form";
import { useSignUp } from "../hooks";
import { signUpSchema } from "../schemas";
import type { SignUpFormValues } from "../schemas/sign-up.schema";
import { mapGraphQLErrorsToForm } from "../utils";
import { useIntl } from "react-intl";

/**
 * Sign-up page container component.
 * Handles form state, submission, and navigation logic.
 */
export default function SignUpPage() {
  const adminIntl = useIntl();
  const router = useRouter();
  const { signUp, loading } = useSignUp();
  const toast = useToast();

  const form = useForm<SignUpFormValues>({
    resolver: zodResolver(signUpSchema),
    defaultValues: {
      email: "",
      password: "",
    },
    mode: "onSubmit",
  });

  const onSubmit = useCallback(
    async (values: SignUpFormValues) => {
      const result = await signUp({
        email: values.email,
        password: values.password,
      });

      if (!result.success) {
        const { generalErrors } = mapGraphQLErrorsToForm<SignUpFormValues>(
          result.userErrors,
          form.setError,
          adminIntl,
          ["email", "password"],
        );

        toast.userErrors(generalErrors.map((message) => ({ message })));
        return;
      }

      toast.success("admin.auth.signUp.signUpPage.accountCreatedSuccessfully");
      router.push("/onboarding/complete-profile");
    },
    [adminIntl, signUp, form.setError, router, toast],
  );

  return <SignUpForm form={form} onSubmit={onSubmit} loading={loading} />;
}
