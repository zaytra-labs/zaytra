import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from "react";
import { AuthError, type AuthConfiguration } from "../../core/protocol.js";
import { format } from "../localization.js";
import { useAuthUi } from "../provider.js";
import { Alert, AlertDescription } from "../ui/alert.js";
import { Button } from "../ui/button.js";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../ui/card.js";
import { AlertTriangle, ArrowLeft, Info, ProviderIcon } from "../ui/icons.js";
import { Input, PasswordInput } from "../ui/input.js";
import { Label } from "../ui/label.js";
import { OtpInput } from "../ui/otp-input.js";

export interface AppearanceProps {
  /** Class of the outer card. */
  className?: string;
}

/** The Clerk-like card: logo, centered title, body and a muted footer. */
export function AuthCard({
  title,
  description,
  children,
  footer,
  className,
  onBack,
}: {
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
  onBack?: () => void;
}) {
  const { logo, t, hook, style } = useAuthUi();
  return (
    <Card
      style={style}
      {...hook("card", "w-full max-w-[25rem] gap-0 overflow-hidden py-0", className)}
    >
      <CardHeader {...hook("header", "relative gap-2 px-8 pt-8 pb-6 text-center")}>
        {onBack ? (
          <Button
            variant="ghost"
            size="icon-sm"
            className="absolute top-4 left-4 text-muted-foreground"
            onClick={onBack}
            aria-label={t.back}
          >
            <ArrowLeft />
          </Button>
        ) : null}
        {logo ? <div {...hook("logo", "mx-auto mb-2 flex justify-center")}>{logo}</div> : null}
        <CardTitle {...hook("title")}>{title}</CardTitle>
        {description ? (
          <CardDescription {...hook("subtitle")}>{description}</CardDescription>
        ) : null}
      </CardHeader>
      <CardContent {...hook("body", "flex flex-col gap-6 px-8 pb-8")}>{children}</CardContent>
      {footer ? (
        <div
          {...hook(
            "footer",
            "border-t bg-muted/50 px-8 py-4 text-center text-sm text-muted-foreground",
          )}
        >
          {footer}
        </div>
      ) : null}
    </Card>
  );
}

export function FooterLink({
  prompt,
  label,
  href,
}: {
  prompt: ReactNode;
  label: ReactNode;
  href: string;
}) {
  const { navigate } = useAuthUi();
  return (
    <p>
      {prompt}{" "}
      <a
        href={href}
        className="underline underline-offset-4 hover:text-foreground"
        onClick={(event) => {
          if (plainClick(event)) {
            event.preventDefault();
            navigate(href);
          }
        }}
      >
        {label}
      </a>
    </p>
  );
}

/**
 * A click that the page may handle as in-app navigation: a primary click without modifier keys.
 * Cmd/Ctrl/Shift/Alt-clicks and middle clicks keep the browser's own behaviour (a new tab or window).
 */
export function plainClick(event: {
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
}) {
  return (
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

/** An inline error: the localized message of `error`, or `text` when there is no error. */
export function ErrorMessage({ error, text }: { error: unknown; text?: string }) {
  const { message, hook } = useAuthUi();
  if (!error && !text) {
    return null;
  }
  return (
    <Alert variant="destructive" {...hook("alert")}>
      <AlertTriangle />
      <AlertDescription>{error ? message(error) : text}</AlertDescription>
    </Alert>
  );
}

/** The realm's sign-in configuration with a retry for a failed load. */
export function useConfiguration() {
  const { client } = useAuthUi();
  const [state, setState] = useState<{
    data: AuthConfiguration | null;
    error: unknown;
  }>({ data: null, error: null });
  const [round, setRound] = useState(0);
  useEffect(() => {
    let active = true;
    client.configuration().then(
      (data) => active && setState({ data, error: null }),
      (error: unknown) => active && setState({ data: null, error }),
    );
    return () => {
      active = false;
    };
  }, [client, round]);
  return {
    ...state,
    retry: () => {
      setState({ data: null, error: null });
      setRound((value) => value + 1);
    },
  };
}

export function Notice({ children }: { children: ReactNode }) {
  const { hook } = useAuthUi();
  return (
    <Alert role="status" {...hook("notice", "bg-muted")}>
      <Info />
      <AlertDescription className="text-foreground">{children}</AlertDescription>
    </Alert>
  );
}

export function Field({
  label,
  hint,
  error,
  errorId,
  children,
  htmlFor,
  aside,
}: {
  label: ReactNode;
  hint?: ReactNode;
  /** A problem with this field, shown right below it. */
  error?: ReactNode;
  errorId?: string;
  children: ReactNode;
  htmlFor: string;
  aside?: ReactNode;
}) {
  return (
    <div className="grid gap-2" data-slot="auth-field">
      <div className="flex h-4 items-center justify-between gap-2">
        <Label htmlFor={htmlFor}>{label}</Label>
        {aside}
      </div>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      {error ? (
        <p id={errorId} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Field names: the input's `name` and its `data-zaytra-field`, a stable hook for tests. */
export type FieldName =
  | "emailAddress"
  | "phoneNumber"
  | "password"
  | "currentPassword"
  | "newPassword"
  | "confirmPassword"
  | "firstName"
  | "lastName"
  | "newEmail"
  | "backupCode";

export function TextField({
  label,
  hint,
  aside,
  field,
  ...props
}: {
  label: ReactNode;
  hint?: ReactNode;
  aside?: ReactNode;
  field: FieldName;
} & React.ComponentProps<typeof Input>) {
  const id = useId();
  const { hook } = useAuthUi();
  return (
    <Field label={label} hint={hint} htmlFor={id} aside={aside}>
      <Input
        id={id}
        name={field}
        data-zaytra-field={field}
        {...props}
        {...hook("input", props.className)}
      />
    </Field>
  );
}

export function PasswordField({
  label,
  hint,
  error,
  aside,
  field,
  ...props
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  aside?: ReactNode;
  field: FieldName;
} & Omit<React.ComponentProps<"input">, "type">) {
  const id = useId();
  const { t, hook } = useAuthUi();
  return (
    <Field
      label={label}
      hint={hint}
      error={error}
      errorId={id + "-error"}
      htmlFor={id}
      aside={aside}
    >
      <PasswordInput
        id={id}
        name={field}
        data-zaytra-field={field}
        showLabel={t.showPassword}
        hideLabel={t.hidePassword}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? id + "-error" : undefined}
        {...props}
        {...hook("input", props.className)}
      />
    </Field>
  );
}

/** The offline access notice: continuing is the user's consent to stay signed in. */
export function ConsentNotice({ session }: { session: AuthConfiguration["session"] }) {
  const { t, appName, hook } = useAuthUi();
  if (session.offlineAccess !== "consent") {
    return null;
  }
  return (
    <p {...hook("consent", "text-center text-xs text-muted-foreground")}>
      {format(t.consentNotice, {
        app: appName,
        days: Math.max(1, Math.round(session.maxAge / 86400)),
      })}
    </p>
  );
}

export function Divider() {
  const { t, hook } = useAuthUi();
  return (
    <div {...hook("divider", "flex items-center gap-4")}>
      <div className="h-px flex-1 bg-border" />
      <span className="text-xs text-muted-foreground">{t.or}</span>
      <div className="h-px flex-1 bg-border" />
    </div>
  );
}

const providerNames: Record<string, string> = { google: "Google", facebook: "Facebook" };
export function providerName(provider: string) {
  return providerNames[provider] ?? provider.charAt(0).toUpperCase() + provider.slice(1);
}

export function SocialButtons({
  providers,
  pending,
  disabled,
  onSelect,
}: {
  providers: string[];
  pending: string | null;
  disabled?: boolean;
  onSelect(provider: string): void;
}) {
  const { t, hook } = useAuthUi();
  if (!providers.length) {
    return null;
  }
  const compact = providers.length > 2;
  return (
    <div {...hook("socialButtons", "grid gap-2", compact ? "grid-cols-3" : "grid-cols-1")}>
      {providers.map((provider) => (
        <Button
          key={provider}
          variant="outline"
          {...hook("socialButton", "w-full")}
          data-zaytra-provider={provider}
          loading={pending === provider}
          disabled={disabled || (pending !== null && pending !== provider)}
          onClick={() => onSelect(provider)}
          aria-label={format(t.continueWith, { provider: providerName(provider) })}
        >
          {pending === provider ? null : <ProviderIcon provider={provider} />}
          {compact ? null : (
            <span>{format(t.continueWith, { provider: providerName(provider) })}</span>
          )}
        </Button>
      ))}
    </div>
  );
}

/** Seconds left until `until` (epoch milliseconds), updated every second. */
export function useCountdown(until: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until <= now) {
      return;
    }
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [until, now]);
  return Math.max(0, Math.ceil((until - now) / 1000));
}

const noSubscription = () => () => {};

/** `false` during the server render and hydration, `true` afterwards. */
export function useHydrated() {
  return useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
}

/**
 * Read one query parameter of the current page. The server render and hydration see `null`, the
 * client then re-renders with the real value, so server-rendered pages hydrate without mismatches.
 */
export function useQueryParam(name: string) {
  return useSyncExternalStore(
    noSubscription,
    () => new URLSearchParams(window.location.search).get(name),
    () => null,
  );
}

/** Async form state: pending flag, error and a submit wrapper. */
/**
 * One form action at a time. `cooling` stays true while the server's `Retry-After` delay runs, so
 * the form cannot send another attempt before IAM accepts one.
 */
export function useSubmit() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // An object per failure, so the same delay twice in a row restarts the timer.
  const [delay, setDelay] = useState<{ seconds: number } | null>(null);
  // A second click before React re-renders must not send a second request.
  const busy = useRef(false);
  useEffect(() => {
    if (!delay) {
      return;
    }
    const timer = setTimeout(() => setDelay(null), delay.seconds * 1000);
    return () => clearTimeout(timer);
  }, [delay]);
  async function run<T>(task: () => Promise<T>): Promise<T | undefined> {
    if (busy.current) {
      return undefined;
    }
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      return await task();
    } catch (issue) {
      const failure = issue instanceof AuthError ? issue : new AuthError("AUTH_UNAVAILABLE", 503);
      // Shown together with the error, so the form is never enabled while IAM asks to wait.
      setError(failure);
      setDelay(failure.retryAfter ? { seconds: failure.retryAfter } : null);
      return undefined;
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return { pending, error, setError, run, cooling: delay !== null };
}

export function onSubmit(handler: () => void) {
  return (event: FormEvent) => {
    event.preventDefault();
    handler();
  };
}

/** The one-time code step shared by sign-in and sign-up. */
export function CodeStep({
  identifier,
  channel,
  length,
  resendAt,
  pending,
  error,
  onVerify,
  onResend,
  onBack,
  className,
}: {
  identifier: string;
  channel: "email" | "phone";
  length: number;
  resendAt: number;
  pending: boolean;
  error: unknown;
  onVerify(code: string): void;
  onResend(): void;
  onBack(): void;
  className?: string;
}) {
  const { t } = useAuthUi();
  const [code, setCode] = useState("");
  const seconds = useCountdown(resendAt);
  useEffect(() => {
    if (error) {
      setCode("");
    }
  }, [error]);
  return (
    <AuthCard
      className={className}
      onBack={onBack}
      title={format(t.codeStepTitle, {
        channel: channel === "email" ? t.codeChannelEmail : t.codeChannelPhone,
      })}
      description={format(t.codeStepSubtitle, { identifier })}
    >
      <form
        className="flex flex-col gap-6"
        onSubmit={onSubmit(() => code.length === length && onVerify(code))}
      >
        <OtpInput
          length={length}
          value={code}
          onChange={setCode}
          onComplete={onVerify}
          disabled={pending}
          invalid={Boolean(error)}
          autoFocus
          label={t.codeLabel}
        />
        <ErrorMessage error={error} />
        <PrimaryButton loading={pending} disabled={code.length < length}>
          {t.continue}
        </PrimaryButton>
        <Button
          variant="link"
          size="sm"
          className="mx-auto h-auto p-0"
          disabled={seconds > 0 || pending}
          onClick={onResend}
        >
          {seconds > 0 ? format(t.resendCodeIn, { seconds }) : t.resendCode}
        </Button>
        <Button
          variant="link"
          size="sm"
          className="mx-auto h-auto p-0"
          disabled={pending}
          onClick={onBack}
        >
          {t.useAnotherMethod}
        </Button>
      </form>
    </AuthCard>
  );
}

/** "Check your email" after sign-up when the email must be verified first. */
export function VerifyEmailNotice({
  email,
  onResend,
  pending,
  error,
  resent,
  onBack,
  className,
}: {
  email: string;
  onResend(): void;
  pending: boolean;
  error: unknown;
  resent: boolean;
  onBack(): void;
  className?: string;
}) {
  const { t } = useAuthUi();
  return (
    <AuthCard
      className={className}
      onBack={onBack}
      title={t.verifyEmailTitle}
      description={format(t.verifyEmailSubtitle, { email })}
    >
      {resent ? <Notice>{t.linkResent}</Notice> : null}
      <ErrorMessage error={error} />
      <Button variant="outline" className="w-full" loading={pending} onClick={onResend}>
        {t.resendLink}
      </Button>
    </AuthCard>
  );
}

/** The main action of a form; `appearance.elements.primaryButton` applies to it. */
export function PrimaryButton({ className, ...props }: React.ComponentProps<typeof Button>) {
  const { hook } = useAuthUi();
  return <Button type="submit" {...props} {...hook("primaryButton", "w-full", className)} />;
}

/**
 * The second factor of a platform user: a 6-digit code from the authenticator app, or a backup
 * code. Used by sign-in and by the reverification dialog.
 */
export function FactorForm({
  pending,
  error,
  cooling,
  enrolling = false,
  onVerify,
}: {
  pending: boolean;
  error: unknown;
  cooling?: boolean;
  enrolling?: boolean;
  onVerify(method: "totp" | "backup", code: string): void;
}) {
  const { t } = useAuthUi();
  const [backup, setBackup] = useState(false);
  const [code, setCode] = useState("");
  const ready = backup ? code.trim().length > 0 : /^[0-9]{6}$/u.test(code);
  const verify = (value: string) => {
    setCode("");
    onVerify(backup ? "backup" : "totp", backup ? value.trim() : value);
  };
  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={onSubmit(() => {
        if (ready) {
          verify(code);
        }
      })}
    >
      <p className="text-center text-sm text-muted-foreground">
        {backup ? t.factorBackupSubtitle : t.factorSubtitle}
      </p>
      {backup ? (
        <TextField
          label={t.backupCodeLabel}
          field="backupCode"
          autoComplete="one-time-code"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={64}
          autoFocus
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
      ) : (
        <OtpInput
          length={6}
          value={code}
          onChange={setCode}
          onComplete={(value) => {
            if (!cooling) {
              verify(value);
            }
          }}
          disabled={pending || cooling}
          invalid={Boolean(error)}
          autoFocus
          label={t.codeLabel}
        />
      )}
      <ErrorMessage error={error} />
      <PrimaryButton loading={pending} disabled={cooling || !ready}>
        {enrolling ? t.twoFactorConfirm : t.continue}
      </PrimaryButton>
      {!enrolling && (
        <Button
          variant="link"
          size="sm"
          className="mx-auto h-auto p-0"
          disabled={pending}
          onClick={() => {
            setCode("");
            setBackup(!backup);
          }}
        >
          {backup ? t.useAuthenticator : t.useBackupCode}
        </Button>
      )}
    </form>
  );
}
