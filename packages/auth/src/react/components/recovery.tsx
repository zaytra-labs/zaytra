/**
 * @e2eScope Recovery
 * @e2e UI-rcrq — Give the same answer to a reset request for an unknown address
 * @e2e UI-rcst — Set a valid new password that replaces the previous one
 * @e2e UI-rcln — Lead from a broken recovery or verification link to the next step
 * @e2e UI-rccf — Ask for a sign-in before a new email address is confirmed
 */
import { useEffect, useState } from "react";
import { format } from "../localization.js";
import { useAuth, useAuthUi, withReturnUrl } from "../provider.js";
import { Button } from "../ui/button.js";
import {
  AuthCard,
  ErrorMessage,
  FooterLink,
  PasswordField,
  TextField,
  onSubmit,
  useConfiguration,
  useHydrated,
  useQueryParam,
  useSubmit,
  type AppearanceProps,
} from "./shared.js";
import { LoadingCard } from "./sign-in.js";

/** Request a password reset link by email. */
export function ForgotPassword({ className }: AppearanceProps) {
  const { client, routes, t, navigate } = useAuthUi();
  const prefill = useQueryParam("email");
  const [email, setEmail] = useState("");
  useEffect(() => {
    if (prefill) {
      setEmail((current) => current || prefill);
    }
  }, [prefill]);
  const [sent, setSent] = useState(false);
  const { pending, error, run } = useSubmit();
  const backToSignIn = <FooterLink prompt="" label={t.backToSignIn} href={routes.signInUrl} />;

  if (sent) {
    return (
      <AuthCard
        className={className}
        title={t.resetSentTitle}
        description={format(t.resetSentSubtitle, { email })}
      >
        <Button variant="outline" className="w-full" onClick={() => navigate(routes.signInUrl)}>
          {t.backToSignIn}
        </Button>
      </AuthCard>
    );
  }
  return (
    <AuthCard
      className={className}
      title={t.forgotTitle}
      description={t.forgotSubtitle}
      footer={backToSignIn}
    >
      <form
        className="flex flex-col gap-6"
        onSubmit={onSubmit(() =>
          run(async () => {
            const attempt = await client.start({ channel: "recovery" });
            await client.step(attempt, { kind: "password/forgot", email });
            setSent(true);
          }),
        )}
      >
        <TextField
          label={t.emailLabel}
          field="emailAddress"
          type="email"
          autoComplete="email"
          placeholder={t.emailPlaceholder}
          required
          autoFocus
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <ErrorMessage error={error} />
        <Button type="submit" className="w-full" loading={pending}>
          {t.sendResetLink}
        </Button>
      </form>
    </AuthCard>
  );
}

/** Set a new password. Render it on the `resetPassword` page of the route handler. */
export function ResetPassword({ className }: AppearanceProps) {
  const { client, routes, t, navigate } = useAuthUi();
  const configuration = useConfiguration();
  const invalidLink = useQueryParam("error") !== null;
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [localError, setLocalError] = useState<{ field: "new" | "confirm"; text: string }>();
  // Kept in the address too: the sign-out that follows a reset may remount the page.
  const [finished, setDone] = useState(false);
  const succeeded = useQueryParam("result") === "success";
  const done = finished || succeeded;
  const { pending, error, run } = useSubmit();
  const ticketGone = error instanceof Error && "code" in error && error.code === "INVALID_TICKET";

  if (invalidLink || ticketGone) {
    return (
      <AuthCard
        className={className}
        title={t.resetInvalidTitle}
        description={t.resetInvalidSubtitle}
      >
        <Button className="w-full" onClick={() => navigate(routes.forgotPasswordUrl)}>
          {t.requestNewLink}
        </Button>
      </AuthCard>
    );
  }
  if (done) {
    return (
      <AuthCard className={className} title={t.resetDoneTitle} description={t.resetDoneSubtitle}>
        <Button className="w-full" onClick={() => navigate(routes.signInUrl)}>
          {t.signInLink}
        </Button>
      </AuthCard>
    );
  }
  if (!configuration.data && !configuration.error) {
    return <LoadingCard className={className} />;
  }
  const minLength = configuration.data?.methods.password.minLength ?? 8;
  return (
    <AuthCard className={className} title={t.resetTitle} description={t.resetSubtitle}>
      <form
        className="flex flex-col gap-6"
        onSubmit={onSubmit(() => {
          setLocalError(undefined);
          if (password.length < minLength) {
            setLocalError({ field: "new", text: format(t.passwordTooShort, { min: minLength }) });
          } else if (password !== confirm) {
            setLocalError({ field: "confirm", text: t.passwordsDoNotMatch });
          } else {
            void run(async () => {
              await client.resetPassword(password);
              window.history.replaceState(window.history.state, "", "?result=success");
              setDone(true);
            });
          }
        })}
      >
        <PasswordField
          label={t.newPasswordLabel}
          field="newPassword"
          autoComplete="new-password"
          required
          autoFocus
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          hint={format(t.passwordHint, { min: minLength })}
          error={localError?.field === "new" ? localError.text : undefined}
        />
        <PasswordField
          label={t.confirmPasswordLabel}
          field="confirmPassword"
          autoComplete="new-password"
          required
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          error={localError?.field === "confirm" ? localError.text : undefined}
        />
        <ErrorMessage error={error} />
        <Button type="submit" className="w-full" loading={pending}>
          {t.resetButton}
        </Button>
      </form>
    </AuthCard>
  );
}

/** The result page of an email verification link (`?result=success|invalid`). */
export function VerifyEmail({ className }: AppearanceProps) {
  const { routes, t, navigate } = useAuthUi();
  const success = useQueryParam("result") === "success";
  if (!useHydrated()) {
    return <LoadingCard className={className} />;
  }
  return (
    <AuthCard
      className={className}
      title={success ? t.verifiedTitle : t.verifyInvalidTitle}
      description={success ? t.verifiedSubtitle : t.verifyInvalidSubtitle}
    >
      <Button className="w-full" onClick={() => navigate(routes.signInUrl)}>
        {t.signInLink}
      </Button>
    </AuthCard>
  );
}

/** Confirm an email change from the link, in the browser that requested it. */
export function ConfirmEmailChange({ className }: AppearanceProps) {
  const { client, routes, t, navigate, returnUrlParam } = useAuthUi();
  const { isLoaded, isSignedIn, reload } = useAuth();
  const invalidLink = useQueryParam("error") !== null;
  const [done, setDone] = useState(false);
  const { pending, error, run } = useSubmit();

  if (invalidLink) {
    return (
      <AuthCard
        className={className}
        title={t.confirmEmailInvalidTitle}
        description={t.confirmEmailInvalidSubtitle}
      >
        <Button className="w-full" onClick={() => navigate(routes.accountUrl)}>
          {t.manageAccount}
        </Button>
      </AuthCard>
    );
  }
  if (done) {
    return (
      <AuthCard
        className={className}
        title={t.confirmEmailDoneTitle}
        description={t.confirmEmailDoneSubtitle}
      >
        <Button className="w-full" onClick={() => navigate(routes.accountUrl)}>
          {t.manageAccount}
        </Button>
      </AuthCard>
    );
  }
  if (!isLoaded) {
    return <LoadingCard className={className} />;
  }
  return (
    <AuthCard
      className={className}
      title={t.confirmEmailTitle}
      description={isSignedIn ? t.confirmEmailSubtitle : t.signInToConfirm}
    >
      <ErrorMessage error={error} />
      {isSignedIn ? (
        <Button
          className="w-full"
          loading={pending}
          onClick={() =>
            run(async () => {
              await client.account("email/confirm");
              await reload();
              setDone(true);
            })
          }
        >
          {t.confirmEmailButton}
        </Button>
      ) : (
        <Button
          className="w-full"
          onClick={() =>
            navigate(withReturnUrl(routes.signInUrl, window.location.pathname, returnUrlParam))
          }
        >
          {t.signInLink}
        </Button>
      )}
    </AuthCard>
  );
}
