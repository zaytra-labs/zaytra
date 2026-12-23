import { createAuthProxy } from "@zaytra/auth/nextjs";
import { getRealm } from "./auth";

/** Sends visitors without a session to sign-in before protected pages render. */
const options = {
  // The sign-in page and the auth route handler are always public. Email links open the others.
  publicRoutes: [
    "/",
    "/sign-up",
    "/forgot-password",
    "/reset-password",
    "/verify-email",
    "/confirm-email",
  ],
};

export function proxy(request: Request) {
  return createAuthProxy(getRealm(), options)(request);
}

// API routes are left out: they verify the access token and answer 401 themselves.
export const config = {
  matcher: ["/((?!api/|_next/|favicon.ico|.*\\..*).*)"],
};
