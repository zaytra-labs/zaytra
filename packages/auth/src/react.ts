/**
 * `@zaytra/auth/react`: Clerk-style sign-in, sign-up, recovery and account components on
 * shadcn/ui, with the provider and hooks. The built entry starts with "use client".
 */
export { ZaytraAuthProvider } from "./react/root.js";
export {
  useAuth,
  useAuthClient,
  useAuthState,
  useReverification,
  useUser,
  SignedIn,
  SignedOut,
  AuthLoading,
  Protect,
  RedirectToSignIn,
  withReturnUrl,
  appearanceStyle,
  type Appearance,
  type AppearanceElement,
  type AppearanceVariables,
  type AuthRoutes,
  type UseAuthResult,
  type ZaytraAuthProviderProps,
} from "./react/provider.js";
export {
  defaultLocalization,
  type Localization,
  type LocalizationOverrides,
} from "./react/localization.js";
export { SignIn, type SignInProps } from "./react/components/sign-in.js";
export { SignUp, type SignUpProps } from "./react/components/sign-up.js";
export {
  ForgotPassword,
  ResetPassword,
  VerifyEmail,
  ConfirmEmailChange,
} from "./react/components/recovery.js";
export {
  UserProfile,
  UserAvatar,
  type UserProfilePageProps,
  type UserProfileProps,
} from "./react/components/user-profile.js";
export {
  UserButton,
  type UserButtonActionProps,
  type UserButtonLinkProps,
  type UserButtonProps,
} from "./react/components/user-button.js";
export { SignInButton, SignUpButton, SignOutButton } from "./react/components/buttons.js";
export type { AppearanceProps } from "./react/components/shared.js";
export * from "./index.js";
