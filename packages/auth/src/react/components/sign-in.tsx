/**
 * @e2eScope Sign-in
 * @e2e UI-s1st — Explain each sign-in step, reveal the password and return to the address
 * @e2e UI-s1cd — Sign in with an email code after a wrong code
 * @e2e UI-s1am — Leave the email code step for the password
 * @e2e UI-s1bc — Sign in once with a backup code instead of the authenticator
 * @e2e UI-s1rl — Make the user wait after repeated wrong passwords
 * @e2e UI-s1ex — Start again from the same form after an attempt expired
 * @e2e UI-s1lk — Keep the requested page between sign-in and sign-up and reject a foreign one
 * @e2e UI-s1un — Explain provider failures and recover when the service returns
 * @e2e UI-mfad — Set up the second factor that the installation requires
 */
import { safeReturnUrl } from "../../core/protocol.js";
import { useEffect, useRef, useState } from "react";
import { AuthError, type LoginResult, type LoginStep } from "../../core/protocol.js";
import { format } from "../localization.js";
import { EnrollmentDetails } from "./enrollment-details.js";
import { useAuth, useAuthUi, useReturnUrl, withReturnUrl } from "../provider.js";
import { Button } from "../ui/button.js";
import { Spinner } from "../ui/icons.js";
import {
  AuthCard,
  CodeStep,
  Divider,
  ConsentNotice,
  ErrorMessage,
  FactorForm,
  FooterLink,
  PasswordField,
  PrimaryButton,
  SocialButtons,
  TextField,
  VerifyEmailNotice,
  onSubmit,
  plainClick,
  useConfiguration,
  useQueryParam,
  useSubmit,
  type AppearanceProps,
} from "./shared.js";

type Screen =
  | { name: "start" }
  | { name: "password"; enrolled?: boolean }
  | { name: "code"; channel: "email" | "phone"; resendAt: number }
  | { name: "verify"; resent: boolean }
  | { name: "factor"; setup?: Extract<LoginResult, { status: "two_factor_setup_required" }> };

export interface SignInProps extends AppearanceProps {
  /** Where to go after signing in. Default: `redirect_url` of the page, then `afterSignInUrl`. */
  redirectUrl?: string;
  /** Prefill the email address. */
  initialEmail?: string;
}

const socialErrors = {
  denied: "socialErrorDenied",
  account_not_linked: "socialErrorNotLinked",
  unavailable: "socialErrorUnavailable",
  config: "socialErrorConfig",
} as const;

/** Sign in with a password, an email or SMS code, or a social provider. */
export function SignIn({ className, redirectUrl, initialEmail }: SignInProps) {
  const { client, routes, t, appName, navigate, returnUrlParam } = useAuthUi();
  const { isSignedIn } = useAuth();
  const configuration = useConfiguration();
  const pageReturnUrl = useReturnUrl(routes.afterSignInUrl);
  // A prop may come from page data as well: it gets the same local-path check as the query.
  const returnUrl = redirectUrl ? safeReturnUrl(redirectUrl, routes.afterSignInUrl) : pageReturnUrl;
  const socialError = useQueryParam("error");
  const [screen, setScreen] = useState<Screen>({ name: "start" });
  const [mode, setMode] = useState<"email" | "phone">("email");
  const [email, setEmail] = useState(initialEmail ?? "");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [social, setSocial] = useState<string | null>(null);
  const attempt = useRef<string | null>(null);
  const { pending, error, setError, run, cooling } = useSubmit();

  useEffect(() => {
    if (isSignedIn && !pending) {
      navigate(returnUrl);
    }
  }, [isSignedIn]); // eslint-disable-line react-hooks/exhaustive-deps

  async function send(step: LoginStep): Promise<LoginResult> {
    // Continuing past the consent notice is the user's decision to stay signed in.
    attempt.current ??= await client.start({
      channel: "headless",
      returnUrl,
      consent: configuration.data?.session.offlineAccess === "consent",
    });
    try {
      return await client.step(attempt.current, step);
    } catch (issue) {
      if (issue instanceof AuthError && issue.code === "TRANSACTION_EXPIRED") {
        attempt.current = null;
      }
      throw issue;
    }
  }

  function handle(result: LoginResult | undefined, channel: "email" | "phone" = "email") {
    if (!result) {
      return;
    }
    switch (result.status) {
      case "completed":
        navigate(returnUrl);
        break;
      case "redirect":
        // The provider owns that transaction now; a return to this page starts a new attempt.
        attempt.current = null;
        window.location.assign(result.url);
        break;
      case "otp_sent":
        setScreen({ name: "code", channel, resendAt: Date.now() + result.resendAfter * 1000 });
        break;
      case "verification_required":
        setScreen({ name: "verify", resent: false });
        break;
      case "verification_sent":
        setScreen({ name: "verify", resent: true });
        break;
      case "two_factor_setup_required":
        setPassword("");
        setError(null);
        setScreen({ name: "factor", setup: result });
        break;
      case "sign_in_required":
        if (screen.name !== "factor" || !screen.setup) {
          setError(new AuthError("AUTH_UNAVAILABLE", 503));
          break;
        }
        attempt.current = null;
        setError(null);
        setScreen({ name: "password", enrolled: true });
        break;
      case "two_factor_required":
        setPassword("");
        setError(null);
        setScreen({ name: "factor" });
        break;
      default:
        setError(new AuthError("AUTH_UNAVAILABLE", 503));
    }
  }

  if (configuration.error) {
    return (
      <AuthCard className={className} title={format(t.signInTitle, { app: appName })}>
        <ErrorMessage error={configuration.error} />
        <Button variant="outline" onClick={configuration.retry}>
          {t.retry}
        </Button>
      </AuthCard>
    );
  }
  if (!configuration.data) {
    return <LoadingCard className={className} />;
  }
  const { methods } = configuration.data;
  const back = () => {
    setError(null);
    // A transaction that reached a later step cannot start over; the next try opens a new one.
    attempt.current = null;
    setScreen({ name: "start" });
  };
  const sendEmailCode = () =>
    run(() => send({ kind: "email-otp/send", email })).then((result) => handle(result, "email"));

  if (screen.name === "code") {
    const phoneCode = screen.channel === "phone";
    return (
      <CodeStep
        className={className}
        identifier={phoneCode ? phone : email}
        channel={screen.channel}
        length={(phoneCode ? methods.phoneOtp : methods.emailOtp).codeLength}
        resendAt={screen.resendAt}
        pending={pending}
        error={error}
        onBack={back}
        onResend={() =>
          run(() =>
            send(
              phoneCode
                ? { kind: "phone-otp/send", phoneNumber: phone.trim() }
                : { kind: "email-otp/send", email },
            ),
          ).then((result) => handle(result, screen.channel))
        }
        onVerify={(code) =>
          run(() =>
            send(
              phoneCode
                ? { kind: "phone-otp/verify", phoneNumber: phone.trim(), code }
                : { kind: "email-otp/verify", email, otp: code },
            ),
          ).then((result) => handle(result, screen.channel))
        }
      />
    );
  }

  if (screen.name === "factor") {
    return (
      <AuthCard className={className} onBack={back} title={t.factorTitle}>
        {screen.setup && (
          <div className="flex flex-col gap-3">
            <p className="text-sm font-medium">{t.twoFactorRequired}</p>
            <EnrollmentDetails setup={screen.setup} />
          </div>
        )}
        <FactorForm
          enrolling={!!screen.setup}
          pending={pending}
          error={error}
          cooling={cooling}
          onVerify={(method, code) =>
            void run(() => send({ kind: "two-factor/verify", method, code })).then(handle)
          }
        />
      </AuthCard>
    );
  }

  if (screen.name === "verify") {
    return (
      <VerifyEmailNotice
        className={className}
        email={email}
        resent={screen.resent}
        pending={pending}
        error={error}
        onBack={back}
        onResend={() =>
          run(() => send({ kind: "email-verification/resend", email })).then((result) =>
            handle(result),
          )
        }
      />
    );
  }

  if (screen.name === "password") {
    return (
      <AuthCard
        className={className}
        onBack={back}
        title={t.passwordStepTitle}
        description={screen.enrolled ? t.twoFactorEnrolled : t.passwordStepSubtitle}
      >
        <div className="flex items-center justify-center gap-2 text-sm">
          <span className="truncate font-medium">{email}</span>
          <Button variant="link" size="sm" className="h-auto p-0" onClick={back}>
            {t.edit}
          </Button>
        </div>
        <form
          className="flex flex-col gap-6"
          onSubmit={onSubmit(() =>
            run(() => send({ kind: "password/sign-in", email, password })).then(handle),
          )}
        >
          <PasswordField
            label={t.passwordLabel}
            field="password"
            placeholder={t.passwordPlaceholder}
            autoComplete="current-password"
            autoFocus
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={Boolean(error) || undefined}
            aside={
              methods.password.reset ? (
                <a
                  href={routes.forgotPasswordUrl}
                  className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
                  onClick={(event) => {
                    if (!plainClick(event)) {
                      return;
                    }
                    event.preventDefault();
                    navigate(
                      routes.forgotPasswordUrl +
                        (email ? "?email=" + encodeURIComponent(email) : ""),
                    );
                  }}
                >
                  {t.forgotPassword}
                </a>
              ) : undefined
            }
          />
          <ErrorMessage error={error} />
          <PrimaryButton loading={pending} disabled={cooling}>
            {t.continue}
          </PrimaryButton>
          {methods.emailOtp.signIn ? (
            <Button
              variant="link"
              size="sm"
              className="mx-auto h-auto max-w-full p-0"
              disabled={pending}
              onClick={sendEmailCode}
            >
              <span className="truncate">{format(t.emailCodeMethod, { identifier: email })}</span>
            </Button>
          ) : null}
        </form>
      </AuthCard>
    );
  }

  const providers = methods.social.map(({ provider }) => provider);
  const emailMethod = methods.password.signIn || methods.emailOtp.signIn;
  const phoneMethod = methods.phoneOtp.signIn;
  const usePhone = mode === "phone" || (!emailMethod && phoneMethod);
  const signUpEnabled =
    methods.password.signUp ||
    methods.emailOtp.signUp ||
    methods.phoneOtp.signUp ||
    methods.social.some(({ signUp }) => signUp);
  const socialMessage =
    !error && socialError && socialError in socialErrors
      ? t[socialErrors[socialError as keyof typeof socialErrors]]
      : undefined;

  return (
    <AuthCard
      className={className}
      title={format(t.signInTitle, { app: appName })}
      description={t.signInSubtitle}
      footer={
        signUpEnabled ? (
          <FooterLink
            prompt={t.noAccount}
            label={t.signUpLink}
            href={withReturnUrl(routes.signUpUrl, returnUrl, returnUrlParam)}
          />
        ) : undefined
      }
    >
      <SocialButtons
        providers={providers}
        pending={social}
        disabled={pending || cooling}
        onSelect={(provider) => {
          setSocial(provider);
          void run(() => send({ kind: "social/start", provider }))
            .then(handle)
            .finally(() => setSocial(null));
        }}
      />
      {providers.length && (emailMethod || phoneMethod) ? <Divider /> : null}
      {emailMethod || phoneMethod ? (
        <form
          className="flex flex-col gap-6"
          onSubmit={onSubmit(() => {
            setError(null);
            if (usePhone) {
              void run(() => send({ kind: "phone-otp/send", phoneNumber: phone.trim() })).then(
                (result) => handle(result, "phone"),
              );
            } else if (methods.password.signIn) {
              setScreen({ name: "password" });
            } else {
              void sendEmailCode();
            }
          })}
        >
          {usePhone ? (
            <TextField
              label={t.phoneLabel}
              field="phoneNumber"
              type="tel"
              autoComplete="tel"
              inputMode="tel"
              placeholder={t.phonePlaceholder}
              required
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              aside={
                emailMethod ? (
                  <ModeSwitch label={t.useEmail} onClick={() => setMode("email")} />
                ) : null
              }
            />
          ) : (
            <TextField
              label={t.emailLabel}
              field="emailAddress"
              type="email"
              autoComplete="email"
              placeholder={t.emailPlaceholder}
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              aside={
                phoneMethod ? (
                  <ModeSwitch label={t.usePhone} onClick={() => setMode("phone")} />
                ) : null
              }
            />
          )}
          <ErrorMessage error={error} text={socialMessage} />
          <PrimaryButton loading={pending && social === null} disabled={cooling}>
            {t.continue}
          </PrimaryButton>
          <ConsentNotice session={configuration.data.session} />
        </form>
      ) : (
        <>
          <ErrorMessage error={error} text={socialMessage} />
          {/* Social sign-in also asks for offline access: the notice is shown either way. */}
          <ConsentNotice session={configuration.data.session} />
        </>
      )}
    </AuthCard>
  );
}

export function ModeSwitch({ label, onClick }: { label: string; onClick(): void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
    >
      {label}
    </button>
  );
}

export function LoadingCard({ className }: AppearanceProps) {
  const { t } = useAuthUi();
  return (
    <AuthCard className={className} title={<span className="sr-only">{t.loading}</span>}>
      <div className="flex justify-center py-10 text-muted-foreground">
        <Spinner className="size-6" aria-label={t.loading} />
      </div>
    </AuthCard>
  );
}
