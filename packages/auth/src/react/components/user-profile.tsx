import {
  Children,
  isValidElement,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  AuthError,
  type AccountActions,
  type AccountConnections,
  type AccountSessions,
  type DeviceSession,
  type User,
} from "../../core/protocol.js";
import { format } from "../localization.js";
import { useAuth, useAuthState, useAuthUi } from "../provider.js";
import { Alert, AlertDescription, AlertTitle } from "../ui/alert.js";
import { Avatar, AvatarFallback, AvatarImage } from "../ui/avatar.js";
import { Badge } from "../ui/badge.js";
import { OtpInput } from "../ui/otp-input.js";
import { EnrollmentDetails } from "./enrollment-details.js";
import { Button } from "../ui/button.js";
import { Card } from "../ui/card.js";
import { Monitor, Phone, ProviderIcon, Shield, Spinner, UserIcon } from "../ui/icons.js";
import { Separator } from "../ui/separator.js";
import { cn } from "../ui/utils.js";
import {
  ErrorMessage,
  Notice,
  PasswordField,
  TextField,
  onSubmit,
  providerName,
  useConfiguration,
  useSubmit,
  type AppearanceProps,
} from "./shared.js";

export interface UserProfilePageProps {
  /** Navigation label. */
  label: string;
  /** Unique id of the page, used as `defaultPage`. */
  url: string;
  labelIcon?: ReactNode;
  children?: ReactNode;
}

/** A custom page of `UserProfile`, after the built-in ones: `<UserProfile.Page …>`. */
function UserProfilePage(props: UserProfilePageProps) {
  void props;
  return null;
}

export interface UserProfileProps extends AppearanceProps {
  /** The page shown first: `account`, `security` or the `url` of a custom page. */
  defaultPage?: string;
  /** Built-in pages to leave out, for example when the host shows its own profile form. */
  hiddenPages?: readonly ("account" | "security")[];
  /** `UserProfile.Page` elements. */
  children?: ReactNode;
}

export function initials(user: User | null) {
  const source = user?.name || user?.email || user?.phoneNumber || "?";
  const parts = source.split(/[\s@.]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (user?.name ? (parts[1]?.[0] ?? "") : "")).toUpperCase() || "?";
}

export function UserAvatar({ user, className }: { user: User | null; className?: string }) {
  return (
    <Avatar className={className}>
      {user?.imageUrl ? <AvatarImage src={user.imageUrl} alt="" /> : null}
      <AvatarFallback>{initials(user)}</AvatarFallback>
    </Avatar>
  );
}

/**
 * Account management: profile, email, connected accounts, password and devices, plus the host's
 * own pages. The equivalent of Clerk's `<UserProfile>`.
 */
export function UserProfile({
  className,
  defaultPage = "account",
  hiddenPages = [],
  children,
}: UserProfileProps) {
  const { t, element, style } = useAuthUi();
  const { status, error, retry } = useAuth();
  const custom = Children.toArray(children).flatMap((child) =>
    isValidElement<UserProfilePageProps>(child) && child.type === UserProfilePage
      ? [child.props]
      : [],
  );
  type Page = { id: string; label: string; icon: ReactNode; content: ReactNode };
  const builtIn: Page[] = [
    { id: "account", label: t.profileTab, icon: <UserIcon />, content: <AccountTab /> },
    { id: "security", label: t.securityTitle, icon: <Shield />, content: <SecurityTab /> },
  ];
  const nav: Page[] = builtIn
    .filter((page) => !hiddenPages.includes(page.id as "account" | "security"))
    .concat(
      custom.map((page) => ({
        id: page.url,
        label: page.label,
        icon: page.labelIcon,
        content: page.children,
      })),
    );
  const [tab, setTab] = useState(defaultPage);
  const current = nav.find((page) => page.id === tab) ?? nav[0];
  const root = element("userProfile");
  if (status !== "signed-in") {
    return (
      <Card className={cn("w-full max-w-3xl items-center py-16", className)} style={style}>
        <ProfileUnavailable status={status} error={error} retry={retry} />
      </Card>
    );
  }
  return (
    <Card
      data-zaytra-element={root["data-zaytra-element"]}
      style={style}
      className={cn(
        "w-full max-w-3xl flex-col gap-0 overflow-hidden py-0 sm:min-h-[36rem] sm:flex-row",
        root.extra,
        className,
      )}
    >
      <nav
        data-zaytra-element="userProfileNav"
        className={cn(
          "flex shrink-0 gap-1 overflow-x-auto border-b bg-muted/40 p-3 sm:w-52 sm:flex-col sm:border-r sm:border-b-0 sm:p-4",
          element("userProfileNav").extra,
        )}
        aria-label={t.manageAccount}
      >
        <div className="hidden px-2 pb-4 sm:block">
          <p className="text-lg font-semibold">{t.accountTitle}</p>
          <p className="text-sm text-muted-foreground">{t.accountSubtitle}</p>
        </div>
        {nav.map((item) => (
          <Button
            key={item.id}
            variant="ghost"
            size="sm"
            data-zaytra-page={item.id}
            aria-current={current?.id === item.id ? "page" : undefined}
            className={cn(
              "shrink-0 justify-start gap-2 text-muted-foreground",
              current?.id === item.id && "bg-accent text-accent-foreground",
            )}
            onClick={() => setTab(item.id)}
          >
            {item.icon}
            {item.label}
          </Button>
        ))}
      </nav>
      <div className="min-w-0 flex-1 p-6 sm:p-8">{current?.content}</div>
    </Card>
  );
}

UserProfile.Page = UserProfilePage;

function TabHeader({ title }: { title: string; description?: string }) {
  return <h2 className="mb-4 text-lg font-semibold">{title}</h2>;
}

/** A Clerk-style row: section label on the left, content on the right. */
function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <Separator />
      <section className="grid gap-3 py-5 sm:grid-cols-[9rem_1fr] sm:gap-6">
        <h3 className="text-sm font-medium">{label}</h3>
        <div className="flex min-w-0 flex-col gap-3">{children}</div>
      </section>
    </>
  );
}

/** What `UserProfile` shows while there is no signed-in user. */
function ProfileUnavailable({
  status,
  error,
  retry,
}: {
  status: "loading" | "signed-out" | "blocked";
  error: AuthError | null;
  retry: () => Promise<void>;
}) {
  const { t } = useAuthUi();
  if (status === "loading") {
    return <Spinner className="size-6 text-muted-foreground" aria-label={t.loading} />;
  }
  if (status === "signed-out") {
    return <ErrorMessage error={new AuthError("SIGN_IN_REQUIRED", 401)} />;
  }
  return (
    <div className="flex flex-col items-center gap-4 px-6">
      <ErrorMessage error={error ?? new AuthError("AUTH_UNAVAILABLE", 503)} />
      <Button variant="outline" size="sm" onClick={() => void retry()}>
        {t.retry}
      </Button>
    </div>
  );
}

function useAccountData<T>(load: () => Promise<T>, enabled = true) {
  const { generation } = useAuthState();
  const [state, setState] = useState<{ data: T | null; error: unknown }>({
    data: null,
    error: null,
  });
  // Only the newest request may update the state: a reload, an unmount or another login (a new
  // generation) makes the answers of earlier requests stale.
  const latest = useRef(0);
  const reload = useCallback(() => {
    const request = ++latest.current;
    if (!enabled) {
      return;
    }
    load().then(
      (data) => {
        if (request === latest.current) {
          setState({ data, error: null });
        }
      },
      (error: unknown) => {
        if (request === latest.current) {
          setState({ data: null, error });
        }
      },
    );
  }, [enabled, generation]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    reload();
    return () => {
      latest.current += 1;
    };
  }, [reload]);
  return { ...state, reload };
}

/** Shown when IAM asks for a recent sign-in before a sensitive change. */
/** Shown when the user closed the reverification dialog: offers it again. */
function Reauthenticate() {
  const { t, reverify, hook } = useAuthUi();
  return (
    <Alert {...hook("notice")}>
      <Shield />
      <AlertTitle>{t.reauthTitle}</AlertTitle>
      <AlertDescription>
        <p>{t.reauthDescription}</p>
        <Button size="sm" className="mt-2" onClick={() => void reverify().catch(() => undefined)}>
          {t.reverifyTitle}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

function Problem({ error }: { error: unknown }) {
  if (error instanceof AuthError && error.code === "REAUTHENTICATION_REQUIRED") {
    return <Reauthenticate />;
  }
  return <ErrorMessage error={error} />;
}

function AccountTab() {
  const { client, t } = useAuthUi();
  const { user, reload: reloadUser } = useAuth();
  const configuration = useConfiguration();
  const sessions = useAccountData(() => client.account("sessions"));
  const application = configuration.data?.realm === "application";
  const connections = useAccountData(
    () => client.account("connections"),
    application && Boolean(configuration.data?.methods.social.length),
  );
  const [editing, setEditing] = useState<"profile" | "email" | null>(null);
  const [notice, setNotice] = useState<string>();
  const [linkResult, setLinkResult] = useState<{
    linked: string | null;
    error: string | null;
  } | null>(null);
  useEffect(() => {
    // Read once after mount, then removed from the address so a reload does not show it again.
    const params = new URLSearchParams(window.location.search);
    const result = { linked: params.get("connection"), error: params.get("connection_error") };
    if (!result.linked && !result.error) {
      return;
    }
    setLinkResult(result);
    params.delete("connection");
    params.delete("connection_error");
    const query = params.toString();
    window.history.replaceState(
      window.history.state,
      "",
      window.location.pathname + (query ? "?" + query : "") + window.location.hash,
    );
  }, []);

  return (
    <div className="flex flex-col">
      <TabHeader title={t.profileTitle} description={t.accountSubtitle} />
      {notice ? <Notice>{notice}</Notice> : null}
      <Section label={t.profileSection}>
        {editing === "profile" && user ? (
          <ProfileForm
            user={user}
            onDone={async (saved) => {
              setEditing(null);
              if (saved) {
                await reloadUser();
                setNotice(t.profileUpdated);
              }
            }}
          />
        ) : (
          <div className="flex items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-3">
              <UserAvatar user={user} className="size-12 text-base" />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{user?.name || user?.email}</p>
                {user?.name && user.email ? (
                  <p className="truncate text-sm text-muted-foreground">{user.email}</p>
                ) : null}
              </div>
            </div>
            {application ? (
              <Button variant="outline" size="sm" onClick={() => setEditing("profile")}>
                {t.updateProfile}
              </Button>
            ) : null}
          </div>
        )}
      </Section>
      {user?.email ? (
        <Section label={t.emailSection}>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="truncate font-medium">{user.email}</span>
            <Badge variant="secondary">{t.primary}</Badge>
            <Badge variant="outline">{user.emailVerified ? t.verified : t.unverified}</Badge>
          </div>
          {sessions.data?.emailChangePending ? (
            <PendingEmailChange onCancelled={sessions.reload} />
          ) : null}
          {editing === "email" ? (
            <EmailForm
              onDone={async (result) => {
                setEditing(null);
                if (result) {
                  setNotice(result);
                  sessions.reload();
                  await reloadUser();
                }
              }}
            />
          ) : null}
          {editing !== "email" && sessions.data?.canChangeEmail ? (
            <Button
              variant="outline"
              size="sm"
              className="self-start"
              onClick={() => setEditing("email")}
            >
              {t.changeEmail}
            </Button>
          ) : null}
        </Section>
      ) : null}
      {user?.phoneNumber ? (
        <Section label={t.phoneSection}>
          <div className="flex items-center gap-2 text-sm">
            <Phone className="text-muted-foreground" />
            <span className="font-medium">{user.phoneNumber}</span>
            {user.phoneNumberVerified ? <Badge variant="outline">{t.verified}</Badge> : null}
          </div>
        </Section>
      ) : null}
      {connections.data || connections.error ? (
        <Section label={t.connectionsSection}>
          <ConnectionResult linked={linkResult?.linked} error={linkResult?.error} />
          <Problem error={connections.error} />
          {connections.data ? (
            <ConnectionList data={connections.data} onChanged={connections.reload} />
          ) : null}
        </Section>
      ) : null}
      <Problem error={sessions.error} />
    </div>
  );
}

function ProfileForm({ user, onDone }: { user: User; onDone(saved: boolean): void }) {
  const { client, t } = useAuthUi();
  const [firstName, setFirstName] = useState(user.firstName ?? "");
  const [lastName, setLastName] = useState(user.lastName ?? "");
  const { pending, error, run } = useSubmit();
  return (
    <form
      className="flex flex-col gap-4 rounded-lg border p-4"
      onSubmit={onSubmit(() =>
        run(async () => {
          await client.account("profile/update", {
            firstName: firstName.trim(),
            lastName: lastName.trim() || null,
          });
          onDone(true);
        }),
      )}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={t.firstNameLabel}
          field="firstName"
          required
          maxLength={80}
          autoComplete="given-name"
          value={firstName}
          onChange={(event) => setFirstName(event.target.value)}
        />
        <TextField
          label={t.lastNameLabel}
          field="lastName"
          maxLength={80}
          autoComplete="family-name"
          value={lastName}
          onChange={(event) => setLastName(event.target.value)}
        />
      </div>
      <Problem error={error} />
      <FormActions pending={pending} onCancel={() => onDone(false)} />
    </form>
  );
}

function FormActions({ pending, onCancel }: { pending: boolean; onCancel(): void }) {
  const { t } = useAuthUi();
  return (
    <div className="flex justify-end gap-2">
      <Button variant="ghost" size="sm" onClick={onCancel} disabled={pending}>
        {t.cancel}
      </Button>
      <Button type="submit" size="sm" loading={pending}>
        {t.save}
      </Button>
    </div>
  );
}

function EmailForm({ onDone }: { onDone(notice: string | null): void }) {
  const { client, t } = useAuthUi();
  const [newEmail, setNewEmail] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const { pending, error, run } = useSubmit();
  return (
    <form
      className="flex flex-col gap-4 rounded-lg border p-4"
      onSubmit={onSubmit(() =>
        run(async () => {
          const result = await client.account("email/change", { newEmail, currentPassword });
          onDone(
            result.status === "verification_required"
              ? format(t.emailChangeSent, { email: newEmail })
              : t.emailChanged,
          );
        }),
      )}
    >
      <TextField
        label={t.newEmailLabel}
        field="newEmail"
        type="email"
        autoComplete="email"
        required
        value={newEmail}
        onChange={(event) => setNewEmail(event.target.value)}
      />
      <PasswordField
        label={t.currentPasswordLabel}
        field="currentPassword"
        autoComplete="current-password"
        required
        value={currentPassword}
        onChange={(event) => setCurrentPassword(event.target.value)}
      />
      <Problem error={error} />
      <FormActions pending={pending} onCancel={() => onDone(null)} />
    </form>
  );
}

function PendingEmailChange({ onCancelled }: { onCancelled(): void }) {
  const { client, t } = useAuthUi();
  const { pending, error, run } = useSubmit();
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-dashed p-3 text-sm">
      <p className="text-muted-foreground">{t.emailChangePending}</p>
      <Problem error={error} />
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        loading={pending}
        onClick={() =>
          run(async () => {
            await client.account("email/cancel");
            onCancelled();
          })
        }
      >
        {t.cancelEmailChange}
      </Button>
    </div>
  );
}

const connectionErrors = {
  access_denied: "connectionErrorAccessDenied",
  email_mismatch: "connectionErrorEmailMismatch",
  account_conflict: "connectionErrorAccountConflict",
  reauthentication_required: "connectionErrorReauthentication",
  linking_failed: "connectionErrorFailed",
} as const;

function ConnectionResult({ linked, error }: { linked?: string | null; error?: string | null }) {
  const { t } = useAuthUi();
  if (error) {
    const key = connectionErrors[error as keyof typeof connectionErrors] ?? "connectionErrorFailed";
    if (error === "reauthentication_required") {
      return <Reauthenticate />;
    }
    return <ErrorMessage error={null} text={t[key]} />;
  }
  if (linked === "linked") {
    return <Notice>{t.connectionLinked}</Notice>;
  }
  return null;
}

function ConnectionList({ data, onChanged }: { data: AccountConnections; onChanged(): void }) {
  const { client, t } = useAuthUi();
  const [busy, setBusy] = useState<string | null>(null);
  const { error, run } = useSubmit();
  return (
    <div className="flex flex-col gap-2">
      {data.providers.map(({ provider, enabled, status }) => (
        <div
          key={provider}
          className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2"
        >
          <div className="flex items-center gap-3 text-sm">
            <ProviderIcon provider={provider} />
            <span className="font-medium">{providerName(provider)}</span>
            {status === "connected" ? <Badge variant="secondary">{t.connected}</Badge> : null}
            {status === "conflict" ? (
              <Badge variant="destructive">{t.connectionConflict}</Badge>
            ) : null}
          </div>
          {status === "connected" ? (
            <Button
              variant="ghost"
              size="sm"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              loading={busy === provider}
              disabled={busy !== null}
              onClick={() => {
                setBusy(provider);
                void run(async () => {
                  await client.account("connections/unlink", { provider });
                  onChanged();
                }).finally(() => setBusy(null));
              }}
            >
              {t.disconnect}
            </Button>
          ) : null}
          {enabled && status === "not_connected" ? (
            <Button
              variant="outline"
              size="sm"
              loading={busy === provider}
              disabled={busy !== null}
              onClick={() => {
                setBusy(provider);
                void run(async () => {
                  const { url } = await client.account("connections/link", { provider });
                  window.location.assign(url);
                }).finally(() => setBusy(null));
              }}
            >
              {t.connect}
            </Button>
          ) : null}
        </div>
      ))}
      <Problem error={error} />
    </div>
  );
}

function SecurityTab() {
  const { client, t } = useAuthUi();
  const { signOut } = useAuth();
  const everywhere = useSubmit();
  const sessions = useAccountData(() => client.account("sessions"));
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string>();
  const { pending, error, run } = useSubmit();
  const data = sessions.data;
  return (
    <div className="flex flex-col">
      <TabHeader title={t.securityTitle} description={t.securitySubtitle} />
      {notice ? <Notice>{notice}</Notice> : null}
      <Problem error={sessions.error} />
      {!data && !sessions.error ? (
        <div className="flex justify-center py-10 text-muted-foreground">
          <Spinner className="size-6" aria-label={t.loading} />
        </div>
      ) : null}
      {data ? (
        <>
          <Section label={t.passwordSection}>
            {editing ? (
              <PasswordForm
                mode={data.canChangePassword ? "change" : "set"}
                onDone={(message) => {
                  setEditing(false);
                  if (message) {
                    setNotice(message);
                    sessions.reload();
                  }
                }}
              />
            ) : null}
            {!editing && (data.canChangePassword || data.canSetPassword) ? (
              <div className="flex items-center justify-between gap-4">
                <span className="text-sm tracking-widest text-muted-foreground">
                  {data.canChangePassword ? "••••••••••" : t.noPassword}
                </span>
                <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                  {data.canChangePassword ? t.changePassword : t.setPassword}
                </Button>
              </div>
            ) : null}
            {!editing && !data.canChangePassword && !data.canSetPassword ? (
              <p className="text-sm text-muted-foreground">{t.noPassword}</p>
            ) : null}
          </Section>
          {data.twoFactorEnabled !== undefined ? (
            <Section label={t.twoFactorSection}>
              {data.requireMfa && data.twoFactorEnabled ? (
                <p className="text-sm">{t.twoFactorRequired}</p>
              ) : (
                <TwoFactorSection enabled={data.twoFactorEnabled} />
              )}
            </Section>
          ) : null}
          <Section label={t.devicesSection}>
            <DeviceList data={data} onChanged={sessions.reload} />
            {data.sessions.length > 1 ? (
              <Button
                variant="outline"
                size="sm"
                className="self-start"
                loading={pending}
                onClick={() =>
                  run(async () => {
                    const { revoked } = await client.account("sessions/revoke-others");
                    setNotice(format(t.devicesSignedOut, { count: revoked }));
                    sessions.reload();
                  })
                }
              >
                {t.signOutOtherDevices}
              </Button>
            ) : null}
            <Problem error={error} />
          </Section>
          <Section label={t.allDevicesSection}>
            <Button
              variant="outline"
              size="sm"
              className="self-start border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
              loading={everywhere.pending}
              disabled={everywhere.cooling}
              onClick={() => everywhere.run(() => signOut({ everywhere: true }))}
            >
              {t.signOutEverywhere}
            </Button>
            <Problem error={everywhere.error} />
          </Section>
        </>
      ) : null}
    </div>
  );
}

function PasswordForm({
  mode,
  onDone,
}: {
  mode: "change" | "set";
  onDone(message: string | null): void;
}) {
  const { client, t } = useAuthUi();
  const configuration = useConfiguration();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [localError, setLocalError] = useState<string>();
  const { pending, error, run } = useSubmit();
  const minLength = configuration.data?.methods.password.minLength ?? 8;
  return (
    <form
      className="flex flex-col gap-4 rounded-lg border p-4"
      onSubmit={onSubmit(() => {
        setLocalError(undefined);
        if (newPassword.length < minLength) {
          setLocalError(format(t.passwordTooShort, { min: minLength }));
          return;
        }
        if (newPassword !== confirm) {
          setLocalError(t.passwordsDoNotMatch);
          return;
        }
        void run(async () => {
          if (mode === "change") {
            await client.account("password/change", { currentPassword, newPassword });
            onDone(t.passwordChanged);
          } else {
            await client.account("password/set", { newPassword });
            onDone(t.passwordSet);
          }
        });
      })}
    >
      {mode === "change" ? (
        <PasswordField
          label={t.currentPasswordLabel}
          field="currentPassword"
          autoComplete="current-password"
          required
          value={currentPassword}
          onChange={(event) => setCurrentPassword(event.target.value)}
        />
      ) : null}
      <PasswordField
        label={t.newPasswordLabel}
        field="newPassword"
        autoComplete="new-password"
        required
        value={newPassword}
        onChange={(event) => setNewPassword(event.target.value)}
        hint={format(t.passwordHint, { min: minLength })}
      />
      <PasswordField
        label={t.confirmPasswordLabel}
        field="confirmPassword"
        autoComplete="new-password"
        required
        value={confirm}
        onChange={(event) => setConfirm(event.target.value)}
      />
      <Problem error={error} />
      <ErrorMessage error={null} text={localError} />
      <FormActions pending={pending} onCancel={() => onDone(null)} />
    </form>
  );
}

const BROWSERS: [RegExp, string][] = [
  [/Edg\//, "Edge"],
  [/OPR\//, "Opera"],
  [/Firefox\//, "Firefox"],
  [/Chrome\//, "Chrome"],
  [/Safari\//, "Safari"],
];
const SYSTEMS: [RegExp, string][] = [
  [/iPhone|iPad/, "iOS"],
  [/Android/, "Android"],
  [/Mac OS X/, "macOS"],
  [/Windows/, "Windows"],
  [/Linux/, "Linux"],
];
const formatDate = (value: string) =>
  new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(value),
  );

/** A readable device label from a user agent, without a parsing dependency. */
export function describeDevice(userAgent: string | null) {
  if (!userAgent) {
    return null;
  }
  const browser = BROWSERS.find(([pattern]) => pattern.test(userAgent))?.[1];
  const system = SYSTEMS.find(([pattern]) => pattern.test(userAgent))?.[1];
  const label = [browser, system].filter(Boolean).join(" on ");
  return label || userAgent.slice(0, 60);
}

function DeviceList({ data, onChanged }: { data: AccountSessions; onChanged(): void }) {
  const { client, t } = useAuthUi();
  const [busy, setBusy] = useState<string | null>(null);
  const { error, run } = useSubmit();
  return (
    <ul className="flex flex-col gap-2">
      {data.sessions.map((session: DeviceSession) => (
        <li
          key={session.id}
          className="flex items-start justify-between gap-3 rounded-lg border px-3 py-3"
        >
          <div className="flex min-w-0 gap-3">
            {/iPhone|iPad|Android/.test(session.userAgent ?? "") ? (
              <Phone className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
            ) : (
              <Monitor className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
            )}
            <div className="min-w-0 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">
                  {describeDevice(session.userAgent) ?? t.unknownDevice}
                </span>
                {session.isCurrent ? <Badge variant="secondary">{t.thisDevice}</Badge> : null}
              </div>
              <p className="text-muted-foreground">
                {[session.ipAddress, format(t.lastActive, { date: formatDate(session.updatedAt) })]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
          </div>
          {session.isCurrent ? null : (
            <Button
              variant="ghost"
              size="sm"
              loading={busy === session.id}
              disabled={busy !== null}
              onClick={() => {
                setBusy(session.id);
                void run(async () => {
                  await client.account("sessions/revoke", { sessionId: session.id });
                  onChanged();
                }).finally(() => setBusy(null));
              }}
            >
              {t.signOutDevice}
            </Button>
          )}
        </li>
      ))}
      {error ? (
        <li>
          <Problem error={error} />
        </li>
      ) : null}
    </ul>
  );
}

type FactorSetup = AccountActions["two-factor/enable"]["result"];

/**
 * Two-step verification of a platform user. Turning it on shows the setup key as a QR code and the
 * backup codes, and takes effect after a code from the app confirms it. Confirming or turning it
 * off ends every session, so the page then goes to `afterSignOutUrl`.
 */
function TwoFactorSection({ enabled }: { enabled: boolean }) {
  const { client, t, routes, navigate } = useAuthUi();
  const [editing, setEditing] = useState(false);
  const [password, setPassword] = useState("");
  const [setup, setSetup] = useState<FactorSetup>();
  const [code, setCode] = useState("");
  const { pending, error, setError, run, cooling } = useSubmit();
  const cancel = () => {
    setEditing(false);
    setPassword("");
    setCode("");
    setSetup(undefined);
    setError(null);
  };
  if (!editing) {
    return (
      <div className="flex items-center justify-between gap-4">
        <Badge variant={enabled ? "secondary" : "outline"}>
          {enabled ? t.twoFactorOn : t.twoFactorOff}
        </Badge>
        <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
          {enabled ? t.disableTwoFactor : t.enableTwoFactor}
        </Button>
      </div>
    );
  }
  let label = enabled ? t.disableTwoFactor : t.enableTwoFactor;
  if (setup) {
    label = t.twoFactorConfirm;
  }
  const submit = () =>
    run(async () => {
      if (setup) {
        await client.account("two-factor/confirm", { code });
        navigate(routes.afterSignOutUrl);
      } else if (enabled) {
        await client.account("two-factor/disable", { password });
        navigate(routes.afterSignOutUrl);
      } else {
        setSetup(await client.account("two-factor/enable", { password }));
      }
    }).finally(() => {
      setPassword("");
      setCode("");
    });
  return (
    <form className="flex max-w-md flex-col gap-4" onSubmit={onSubmit(() => void submit())}>
      {setup ? (
        <>
          <EnrollmentDetails setup={setup} />
          <OtpInput length={6} value={code} onChange={setCode} label={t.codeLabel} autoFocus />
        </>
      ) : (
        <PasswordField
          label={t.currentPasswordLabel}
          field="currentPassword"
          autoComplete="current-password"
          autoFocus
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      )}
      <p className="text-sm text-muted-foreground">{t.twoFactorSignOut}</p>
      <ErrorMessage error={error} />
      <div className="flex gap-2">
        <Button
          type="submit"
          size="sm"
          loading={pending}
          disabled={cooling || (setup ? !/^[0-9]{6}$/u.test(code) : !password)}
        >
          {label}
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={cancel}>
          {t.cancel}
        </Button>
      </div>
    </form>
  );
}
