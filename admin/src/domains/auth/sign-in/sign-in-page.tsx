/**
 * @e2eScope Sign-in
 * @e2e SC-a5p1
 * @e2e SC-ea79
 * @e2e UI-s1gn — Signing in returns the user to the requested profile page
 * @e2e UI-s1er — A wrong password keeps the user on the sign-in page with the reason
 */
"use client";

import { SignIn } from "@zaytra/auth/react";

/** Platform sign-in with the methods that IAM enables for Admin. */
export default function SignInPage() {
  return <SignIn />;
}
