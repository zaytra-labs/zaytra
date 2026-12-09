"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useToast } from "zaytra/admin";
import { SignInForm } from "./components/sign-in-form";
import { useSignIn } from "../hooks";
import { signInSchema } from "../schemas";
import type { SignInFormValues } from "../schemas/sign-in.schema";
import { mapGraphQLErrorsToForm } from "../utils";
import { useIntl } from "react-intl";

/**
 * Sign-in page container component.
 * Handles form state, submission, and navigation logic.
 */
export default function SignInPage() {
  const adminIntl = useIntl();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { signIn, loading } = useSignIn();
  const toast = useToast();

  const form = useForm<SignInFormValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: {
      email: "",
      password: "",
      rememberMe: false,
    },
    mode: "onSubmit",
  });

  const onSubmit = async (values: SignInFormValues) => {
    const result = await signIn({
      email: values.email,
      password: values.password,
    });

    if (!result.success) {
      const { generalErrors } = mapGraphQLErrorsToForm<SignInFormValues>(
        result.userErrors,
        form.setError,
        adminIntl,
        ["email", "password"],
      );

      toast.userErrors(generalErrors.map((message) => ({ message })));
      return;
    }

    toast.success("admin.auth.signIn.signInPage.welcomeBack");

    // Redirect to onboarding if profile is incomplete
    if (!result.user?.isProfileComplete) {
      router.push("/onboarding/complete-profile");
      return;
    }

    // Redirect to returnUrl if present, otherwise to default route
    const returnUrl = searchParams.get("returnUrl");
    router.push(returnUrl || "/workspace");
  };

  return <SignInForm form={form} onSubmit={onSubmit} loading={loading} />;
}
