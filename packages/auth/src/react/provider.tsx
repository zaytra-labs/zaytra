import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  AuthClient,
  type AuthClientApi,
  type AuthNotice,
  type AuthStatus,
} from "../core/client.js";
import {
  AuthError,
  isAuthErrorCode,
  REVERIFICATION_ERROR_PARAM,
  safeReturnUrl,
  type User,
} from "../core/protocol.js";
import {
  format,
  mergeLocalization,
  type Localization,
  type LocalizationOverrides,
} from "./localization.js";

export interface AuthRoutes {
  signInUrl: string;
  signUpUrl: string;
  forgotPasswordUrl: string;
  accountUrl: string;
  afterSignInUrl: string;
  afterSignUpUrl: string;
  afterSignOutUrl: string;
}

/** Theme tokens applied to the components, on top of the host's shadcn/ui theme. */
export interface AppearanceVariables {
  colorPrimary?: string;
  colorPrimaryForeground?: string;
  colorBackground?: string;
  colorForeground?: string;
  colorMutedForeground?: string;
  colorDanger?: string;
  colorBorder?: string;
  colorInput?: string;
  colorRing?: string;
  borderRadius?: string;
  fontFamily?: string;
}

/**
 * Element keys of the components. Every element also carries `data-zaytra-element="<key>"`, and
 * form inputs `data-zaytra-field="<field>"`, as stable hooks for styles and tests.
 */
export type AppearanceElement =
  | "card"
  | "header"
  | "logo"
  | "title"
  | "subtitle"
  | "body"
  | "footer"
  | "socialButtons"
  | "socialButton"
  | "divider"
  | "input"
  | "primaryButton"
  | "secondaryButton"
  | "alert"
  | "notice"
  | "consent"
  | "userButton"
  | "userButtonMenu"
  | "userProfile"
  | "userProfileNav"
  | "reverification";

export interface Appearance {
  variables?: AppearanceVariables;
  /** Extra classes per element. */
  elements?: Partial<Record<AppearanceElement, string>>;
}

export interface ZaytraAuthProviderProps extends Partial<AuthRoutes> {
  children?: ReactNode;
  /** Path of the auth route handler. Default `/api/auth`. */
  basePath?: string;
  /** Name shown in titles such as "Sign in to {app}". */
  appName?: string;
  /** Logo rendered at the top of the auth cards. */
  logo?: ReactNode;
  /** Override any user-facing string, for example from your i18n catalog. */
  localization?: LocalizationOverrides;
  appearance?: Appearance;
  /** Query parameter that carries the page to return to. Default `redirect_url`. */
  returnUrlParam?: string;
  /**
   * Client-side navigation, for example `router.push` of your router. Default: a full page load.
   * Navigation to an identity provider always uses a full page load.
   */
  navigate?: (url: string) => void;
  /** Runs before a new login becomes visible: clear API caches here. */
  onLoginChange?: () => unknown;
  /** A preconfigured client, for tests and custom transports. */
  client?: AuthClientApi;
}

interface ReverificationRequest {
  resolve(): void;
  reject(error: AuthError): void;
}

interface AuthContextValue {
  client: AuthClientApi;
  routes: AuthRoutes;
  appName: string;
  logo?: ReactNode;
  t: Localization;
  appearance: Appearance;
  returnUrlParam: string;
  navigate(url: string): void;
  reverify(): Promise<void>;
  reverification: ReverificationRequest | null;
  closeReverification(error?: AuthError): void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function useAuthContext(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error("Zaytra auth components must be rendered inside <ZaytraAuthProvider>.");
  }
  return value;
}

const variableNames: Record<keyof AppearanceVariables, string> = {
  colorPrimary: "--primary",
  colorPrimaryForeground: "--primary-foreground",
  colorBackground: "--card",
  colorForeground: "--foreground",
  colorMutedForeground: "--muted-foreground",
  colorDanger: "--destructive",
  colorBorder: "--border",
  colorInput: "--input",
  colorRing: "--ring",
  borderRadius: "--radius",
  fontFamily: "font-family",
};

/** The CSS custom properties of `appearance.variables`, set on each component root. */
export function appearanceStyle(appearance: Appearance): CSSProperties | undefined {
  const variables = appearance.variables;
  if (!variables) {
    return undefined;
  }
  const style: Record<string, string> = {};
  for (const [key, value] of Object.entries(variables)) {
    const name = variableNames[key as keyof AppearanceVariables];
    if (name && value) {
      style[name === "font-family" ? "fontFamily" : name] = value;
    }
  }
  return style as CSSProperties;
}

/** Internal: the context half of `ZaytraAuthProvider`, which also mounts the dialogs. */
export function AuthContextProvider({
  children,
  basePath,
  appName = "your account",
  logo,
  localization,
  appearance,
  returnUrlParam = "redirect_url",
  navigate,
  onLoginChange,
  client: provided,
  signInUrl = "/sign-in",
  signUpUrl = "/sign-up",
  forgotPasswordUrl = "/forgot-password",
  accountUrl = "/account",
  afterSignInUrl = "/",
  afterSignUpUrl,
  afterSignOutUrl = "/",
}: ZaytraAuthProviderProps) {
  const [client] = useState<AuthClientApi>(() => provided ?? new AuthClient({ basePath }));
  const loginChange = useRef(onLoginChange);
  loginChange.current = onLoginChange;
  useEffect(() => {
    const unsubscribe = client.onLoginChange(() => loginChange.current?.());
    const disconnect = client.connect();
    void client.restore();
    return () => {
      unsubscribe();
      disconnect();
    };
  }, [client]);
  const [reverification, setReverification] = useState<ReverificationRequest | null>(null);
  const pending = useRef<Promise<void> | null>(null);
  const reverify = useCallback(() => {
    // Concurrent sensitive actions share one prompt.
    pending.current ??= new Promise<void>((resolve, reject) => {
      setReverification({ resolve, reject });
    }).finally(() => {
      pending.current = null;
      setReverification(null);
    });
    return pending.current;
  }, []);
  useEffect(() => client.setReverificationHandler(reverify), [client, reverify]);
  useEffect(() => {
    // A social reverification that failed after the provider redirect returns here with a code.
    const url = new URL(window.location.href);
    const code = url.searchParams.get(REVERIFICATION_ERROR_PARAM);
    if (code === null) {
      return;
    }
    url.searchParams.delete(REVERIFICATION_ERROR_PARAM);
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    client.notify(new AuthError(isAuthErrorCode(code) ? code : "ACCESS_DENIED", 403));
  }, [client]);
  const closeReverification = useCallback(
    (error?: AuthError) => {
      if (error) {
        // `useReverification` must not open the dialog again for the action it rejects.
        declined.add(error);
        reverification?.reject(error);
      } else {
        reverification?.resolve();
      }
    },
    [reverification],
  );
  const status = useSyncExternalStore(
    client.subscribe,
    () => client.getSnapshot().status,
    () => "loading" as const,
  );
  const open = useRef(reverification);
  open.current = reverification;
  // An unmounted provider settles a pending reverification, so the waiting action ends too.
  useEffect(() => () => open.current?.reject(new AuthError("LOGIN_CHANGED", 409)), []);
  useEffect(() => {
    // A sign-out, here or in another tab, ends any reverification in progress.
    if (reverification && status === "signed-out") {
      closeReverification(new AuthError("SIGN_IN_REQUIRED", 401));
    }
  }, [status, reverification, closeReverification]);
  const value = useMemo<AuthContextValue>(
    () => ({
      client,
      appName,
      logo,
      t: mergeLocalization(localization),
      appearance: appearance ?? {},
      returnUrlParam,
      reverify,
      reverification,
      closeReverification,
      navigate:
        navigate ??
        ((url: string) => {
          window.location.assign(url);
        }),
      routes: {
        signInUrl,
        signUpUrl,
        forgotPasswordUrl,
        accountUrl,
        afterSignInUrl,
        afterSignUpUrl: afterSignUpUrl ?? afterSignInUrl,
        afterSignOutUrl,
      },
    }),
    [
      client,
      appName,
      logo,
      localization,
      appearance,
      returnUrlParam,
      reverify,
      reverification,
      closeReverification,
      navigate,
      signInUrl,
      signUpUrl,
      forgotPasswordUrl,
      accountUrl,
      afterSignInUrl,
      afterSignUpUrl,
      afterSignOutUrl,
    ],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** The session state of the page. */
export function useAuthState() {
  const { client } = useAuthContext();
  return useSyncExternalStore(client.subscribe, client.getSnapshot, client.getServerSnapshot);
}

export interface UseAuthResult {
  status: AuthStatus;
  isLoaded: boolean;
  isSignedIn: boolean;
  userId: string | null;
  user: User | null;
  /** Increases with every login change: key per-login queries on it. */
  generation: number;
  /** The problem to show, if any. */
  error: AuthError | null;
  /** Why the login was last replaced: navigate, then call `acknowledge`. */
  notice: AuthNotice | null;
  /** A valid access token for your own API (`Authorization: Bearer`), or `null`. */
  getToken(): Promise<string | null>;
  /** Sign out on this device, or everywhere, then go to `redirectUrl` or `afterSignOutUrl`. */
  signOut(options?: { everywhere?: boolean; redirectUrl?: string | false }): Promise<void>;
  /** Reload the user from IAM, for example after a profile change elsewhere. */
  reload(): Promise<void>;
  /** Retry after `blocked`. */
  retry(): Promise<void>;
  acknowledge(): void;
  dismiss(): void;
}

export function useAuth(): UseAuthResult {
  const { client, routes, navigate } = useAuthContext();
  const snapshot = useAuthState();
  const signOut = useCallback(
    async (options?: { everywhere?: boolean; redirectUrl?: string | false }) => {
      await client.signOut({ everywhere: options?.everywhere });
      // An unconfirmed sign-out stays on the page, so the user sees that it may not have ended.
      if (
        options?.redirectUrl !== false &&
        client.getSnapshot().error?.code !== "LOGOUT_UNCONFIRMED"
      ) {
        client.acknowledge();
        navigate(options?.redirectUrl ?? routes.afterSignOutUrl);
      }
    },
    [client, navigate, routes.afterSignOutUrl],
  );
  const reload = useCallback(async () => {
    await client.loadUser();
  }, [client]);
  const retry = useCallback(() => client.restore({ force: true }), [client]);
  // Stable across renders, so effects that depend on it do not run again.
  const getToken = useCallback(() => client.getToken(), [client]);
  return {
    status: snapshot.status,
    isLoaded: snapshot.status !== "loading",
    isSignedIn: snapshot.status === "signed-in",
    userId: snapshot.user?.id ?? null,
    user: snapshot.user,
    generation: snapshot.generation,
    error: snapshot.error,
    notice: snapshot.notice,
    getToken,
    signOut,
    reload,
    retry,
    acknowledge: client.acknowledge,
    dismiss: client.dismiss,
  };
}

export function useUser() {
  const { isLoaded, isSignedIn, user } = useAuth();
  return { isLoaded, isSignedIn, user };
}

/** The low-level client, for custom flows and API clients on the same route handler. */
export function useAuthClient() {
  return useAuthContext().client;
}

/**
 * Wrap a sensitive action. When IAM answers `REAUTHENTICATION_REQUIRED`, the user confirms who
 * they are in a dialog. The action then rejects with `REVERIFIED` and the user repeats it: IAM
 * never runs a declined command after a new sign-in. A cancelled dialog rejects with the original
 * error.
 */
export function useReverification<Args extends unknown[], Result>(
  action: (...args: Args) => Promise<Result>,
): (...args: Args) => Promise<Result> {
  const { reverify } = useAuthContext();
  const latest = useRef(action);
  latest.current = action;
  return useCallback(
    async (...args: Args) => {
      try {
        return await latest.current(...args);
      } catch (error) {
        if (
          !(error instanceof AuthError) ||
          error.code !== "REAUTHENTICATION_REQUIRED" ||
          declined.has(error)
        ) {
          throw error;
        }
        await reverify();
        // IAM requires a new decision after the sign-in: the user repeats the action.
        throw new AuthError("REVERIFIED", 409);
      }
    },
    [reverify],
  );
}

/** Rejections of a closed reverification dialog, which must not open it again. */
const declined = new WeakSet<Error>();

/** Internal: shared component context. */
export function useAuthUi() {
  const context = useAuthContext();
  const { t, appearance } = context;
  const message = useCallback(
    (error: unknown) => {
      const issue = error instanceof AuthError ? error : new AuthError("AUTH_UNAVAILABLE", 503);
      return format(t.errors[issue.code], { seconds: issue.retryAfter ?? 60 });
    },
    [t],
  );
  /** Class and data hook of one appearance element. */
  const element = useCallback(
    (key: AppearanceElement) => ({
      "data-zaytra-element": key,
      extra: appearance.elements?.[key],
    }),
    [appearance],
  );
  /** Props of one element: its stable hook and its classes followed by `appearance.elements`. */
  const hook = useCallback(
    (key: AppearanceElement, ...classes: (string | false | null | undefined)[]) => ({
      "data-zaytra-element": key,
      className: [...classes, appearance.elements?.[key]].filter(Boolean).join(" ") || undefined,
    }),
    [appearance],
  );
  return { ...context, message, element, hook, style: appearanceStyle(appearance) };
}

/** Renders children only for a signed-in user. */
export function SignedIn({ children }: { children?: ReactNode }) {
  return useAuthState().status === "signed-in" ? <>{children}</> : null;
}

/** Renders children only when nobody is signed in. */
export function SignedOut({ children }: { children?: ReactNode }) {
  return useAuthState().status === "signed-out" ? <>{children}</> : null;
}

/** Renders children while the session is being restored. */
export function AuthLoading({ children }: { children?: ReactNode }) {
  return useAuthState().status === "loading" ? <>{children}</> : null;
}

/** Redirects to the sign-in page, returning here afterwards. */
export function RedirectToSignIn({ returnUrl }: { returnUrl?: string }) {
  const { routes, navigate, returnUrlParam } = useAuthContext();
  useEffect(() => {
    const back =
      returnUrl ?? window.location.pathname + window.location.search + window.location.hash;
    navigate(withReturnUrl(routes.signInUrl, back, returnUrlParam));
  }, [navigate, routes.signInUrl, returnUrl, returnUrlParam]);
  return null;
}

/**
 * Renders children for a signed-in user. Others see `fallback`, or are redirected to sign in when
 * `redirect` is set. A `condition` can add an extra check, such as a claim or role.
 */
export function Protect({
  children,
  fallback = null,
  redirect = false,
  condition,
}: {
  children?: ReactNode;
  fallback?: ReactNode;
  redirect?: boolean;
  condition?: (user: User) => boolean;
}) {
  const snapshot = useAuthState();
  if (snapshot.status === "loading" || snapshot.status === "blocked") {
    return null;
  }
  if (snapshot.status === "signed-out") {
    return redirect ? <RedirectToSignIn /> : <>{fallback}</>;
  }
  if (condition && (!snapshot.user || !condition(snapshot.user))) {
    return <>{fallback}</>;
  }
  return <>{children}</>;
}

/** Append a local return URL query parameter to a page path. */
export function withReturnUrl(page: string, returnUrl: string, param = "redirect_url") {
  const safe = safeReturnUrl(returnUrl, "");
  if (!safe) {
    return page;
  }
  return page + (page.includes("?") ? "&" : "?") + param + "=" + encodeURIComponent(safe);
}

/** Internal: the return URL of the current page, falling back to `fallback`. */
export function useReturnUrl(fallback: string) {
  const { returnUrlParam } = useAuthContext();
  return useSyncExternalStore(
    noSubscription,
    () => safeReturnUrl(new URLSearchParams(window.location.search).get(returnUrlParam), fallback),
    () => fallback,
  );
}
const noSubscription = () => () => {};
