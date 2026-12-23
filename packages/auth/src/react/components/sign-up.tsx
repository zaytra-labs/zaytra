/**
 * @e2eScope Sign-up
 * @e2e UI-sunm — Enter the optional name and skip the profile step
 * @e2e UI-suer — Refuse a taken address and a short password
 * @e2e UI-sucl — Show no form when password sign-up is off
 */
import { safeReturnUrl } from "../../core/protocol.js";
import { useEffect, useRef, useState } from "react";
import { AuthError, type LoginResult, type LoginStep } from "../../core/protocol.js";
import { format } from "../localization.js";
import { useAuth, useAuthUi, useReturnUrl, withReturnUrl } from "../provider.js";
import { Button } from "../ui/button.js";
import {
  AuthCard,
  CodeStep,
  Divider,
  ConsentNotice,
  ErrorMessage,
  FooterLink,
  Notice,
  PasswordField,
  PrimaryButton,
  SocialButtons,
  TextField,
  VerifyEmailNotice,
  onSubmit,
  useConfiguration,
  useSubmit,
  type AppearanceProps,
} from "./shared.js";
import { LoadingCard, ModeSwitch } from "./sign-in.js";

type Screen =
  | { name: "form" }
  | { name: "code"; channel: "email" | "phone"; resendAt: number }
  | { name: "verify"; resent: boolean }
  | { name: "done" };

export interface SignUpProps extends AppearanceProps {
  /** Where to go after signing up. Default: `redirect_url` of the page, then `afterSignUpUrl`. */
  redirectUrl?: string;
}

/** Create an account with a password, a one-time code or a social provider. */
export function SignUp({ className, redirectUrl }: SignUpProps) {
  const { client, routes, t, navigate, returnUrlParam } = useAuthUi();
  const { isSignedIn } = useAuth();
  const configuration = useConfiguration();
  const pageReturnUrl = useReturnUrl(routes.afterSignUpUrl);
  // A prop may come from page data as well: it gets the same local-path check as the query.
  const returnUrl = redirectUrl ? safeReturnUrl(redirectUrl, routes.afterSignUpUrl) : pageReturnUrl;
  const [screen, setScreen] = useState<Screen>({ name: "form" });
  const [mode, setMode] = useState<"email" | "phone">("email");
  const [fields, setFields] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    password: "",
  });
  const [social, setSocial] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string>();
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
      case "sign_in_required":
        setScreen({ name: "done" });
        break;
      default:
        setError(new AuthError("AUTH_UNAVAILABLE", 503));
    }
  }

  if (configuration.error) {
    return (
      <AuthCard className={className} title={t.signUpTitle}>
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
  const { methods, requireFirstName } = configuration.data;
  const set = (name: keyof typeof fields) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setFields((current) => ({ ...current, [name]: event.target.value }));
  const back = () => {
    // Changed details start a new transaction instead of continuing the abandoned one.
    attempt.current = null;
    setError(null);
    setScreen({ name: "form" });
  };
  const signInHref = withReturnUrl(routes.signInUrl, returnUrl, returnUrlParam);

  if (screen.name === "done") {
    return (
      <AuthCard className={className} title={t.signUpTitle}>
        <Notice>{t.signUpComplete}</Notice>
        <Button className="w-full" onClick={() => navigate(signInHref)}>
          {t.signInLink}
        </Button>
      </AuthCard>
    );
  }

  if (screen.name === "verify") {
    return (
      <VerifyEmailNotice
        className={className}
        email={fields.email}
        resent={screen.resent}
        pending={pending}
        error={error}
        onBack={back}
        onResend={() =>
          run(() => send({ kind: "email-verification/resend", email: fields.email })).then(
            (result) => handle(result),
          )
        }
      />
    );
  }

  if (screen.name === "code") {
    const phoneCode = screen.channel === "phone";
    return (
      <CodeStep
        className={className}
        identifier={phoneCode ? fields.phone : fields.email}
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
                ? { kind: "phone-otp/send", phoneNumber: fields.phone.trim() }
                : { kind: "email-otp/send", email: fields.email },
            ),
          ).then((result) => handle(result, screen.channel))
        }
        onVerify={(code) =>
          run(() =>
            send(
              phoneCode
                ? { kind: "phone-otp/verify", phoneNumber: fields.phone.trim(), code }
                : { kind: "email-otp/verify", email: fields.email, otp: code },
            ),
          ).then((result) => handle(result, screen.channel))
        }
      />
    );
  }

  const providers = methods.social.filter(({ signUp }) => signUp).map(({ provider }) => provider);
  const passwordSignUp = methods.password.signUp;
  const emailMethod = passwordSignUp || methods.emailOtp.signUp;
  const phoneMethod = methods.phoneOtp.signUp;
  const usePhone = mode === "phone" || (!emailMethod && phoneMethod);
  const { minLength } = methods.password;
  const nothingEnabled = !emailMethod && !phoneMethod && !providers.length;

  function submit() {
    setLocalError(undefined);
    if (usePhone) {
      void run(() => send({ kind: "phone-otp/send", phoneNumber: fields.phone.trim() })).then(
        (result) => handle(result, "phone"),
      );
      return;
    }
    if (!passwordSignUp) {
      void run(() => send({ kind: "email-otp/send", email: fields.email })).then((result) =>
        handle(result, "email"),
      );
      return;
    }
    if (fields.password.length < minLength) {
      setLocalError(format(t.passwordTooShort, { min: minLength }));
      return;
    }
    void run(() =>
      send({
        kind: "password/sign-up",
        email: fields.email,
        password: fields.password,
        ...(fields.firstName.trim() ? { firstName: fields.firstName.trim() } : {}),
        ...(fields.lastName.trim() ? { lastName: fields.lastName.trim() } : {}),
      }),
    ).then((result) => handle(result));
  }

  return (
    <AuthCard
      className={className}
      title={t.signUpTitle}
      description={t.signUpSubtitle}
      footer={<FooterLink prompt={t.haveAccount} label={t.signInLink} href={signInHref} />}
    >
      {nothingEnabled ? <ErrorMessage error={new AuthError("SIGNUP_DISABLED")} /> : null}
      <SocialButtons
        providers={providers}
        pending={social}
        disabled={pending || cooling}
        onSelect={(provider) => {
          setSocial(provider);
          void run(() => send({ kind: "social/start", provider }))
            .then((result) => handle(result))
            .finally(() => setSocial(null));
        }}
      />
      {providers.length && (emailMethod || phoneMethod) ? <Divider /> : null}
      {emailMethod || phoneMethod ? (
        <form className="flex flex-col gap-6" onSubmit={onSubmit(submit)}>
          <div className="flex flex-col gap-6">
            {passwordSignUp && !usePhone ? (
              <div className="grid grid-cols-2 gap-3">
                <TextField
                  label={t.firstNameLabel}
                  field="firstName"
                  autoComplete="given-name"
                  required={requireFirstName}
                  maxLength={80}
                  value={fields.firstName}
                  onChange={set("firstName")}
                  aside={
                    requireFirstName ? null : (
                      <span className="text-xs text-muted-foreground">{t.optional}</span>
                    )
                  }
                />
                <TextField
                  label={t.lastNameLabel}
                  field="lastName"
                  autoComplete="family-name"
                  maxLength={80}
                  value={fields.lastName}
                  onChange={set("lastName")}
                  aside={<span className="text-xs text-muted-foreground">{t.optional}</span>}
                />
              </div>
            ) : null}
            {usePhone ? (
              <TextField
                label={t.phoneLabel}
                field="phoneNumber"
                type="tel"
                autoComplete="tel"
                inputMode="tel"
                placeholder={t.phonePlaceholder}
                required
                value={fields.phone}
                onChange={set("phone")}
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
                value={fields.email}
                onChange={set("email")}
                aside={
                  phoneMethod ? (
                    <ModeSwitch label={t.usePhone} onClick={() => setMode("phone")} />
                  ) : null
                }
              />
            )}
            {passwordSignUp && !usePhone ? (
              <PasswordField
                label={t.passwordLabel}
                field="password"
                autoComplete="new-password"
                required
                minLength={minLength}
                maxLength={methods.password.maxLength}
                value={fields.password}
                onChange={set("password")}
                hint={format(t.passwordHint, { min: minLength })}
                error={localError}
              />
            ) : null}
          </div>
          <ErrorMessage error={error} />
          <PrimaryButton loading={pending && social === null} disabled={cooling}>
            {t.continue}
          </PrimaryButton>
          <ConsentNotice session={configuration.data.session} />
        </form>
      ) : (
        <>
          <ErrorMessage error={error} />
          {/* Social sign-up also asks for offline access: the notice is shown either way. */}
          <ConsentNotice session={configuration.data.session} />
        </>
      )}
    </AuthCard>
  );
}
