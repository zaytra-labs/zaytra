/**
 * @e2eScope Session
 * @e2e UI-rvpw — Confirm an old sign-in with the password
 * @e2e UI-rvcd — Confirm an old sign-in with an email code
 * @e2e UI-rv2f — Ask for a second factor after the password of a protected account
 */
import { useRef, useState } from "react";
import { AuthError, type LoginResult, type LoginStep } from "../../core/protocol.js";
import { format } from "../localization.js";
import { useAuth, useAuthUi } from "../provider.js";
import { Button } from "../ui/button.js";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog.js";
import { OtpInput } from "../ui/otp-input.js";
import {
  ErrorMessage,
  FactorForm,
  PasswordField,
  PrimaryButton,
  SocialButtons,
  onSubmit,
  useConfiguration,
  useCountdown,
  useSubmit,
} from "./shared.js";

type Screen =
  | { name: "choose" }
  | { name: "code"; channel: "email" | "phone"; resendAt: number }
  | { name: "factor" };

/**
 * The dialog that `useReverification` opens: the current user signs in again with a password, a
 * one-time code or a provider, and the route handler swaps the stale session for the new one. The
 * provider renders it; applications never mount it themselves.
 */
export function ReverificationDialog() {
  const { reverification } = useAuthUi();
  // Mounted only while open: a fresh attempt each time, and no configuration request on pages
  // that never ask for a reverification.
  return reverification ? <ReverificationContent /> : null;
}

function ReverificationContent() {
  const { closeReverification, client, t, element, style } = useAuthUi();
  const { user } = useAuth();
  const configuration = useConfiguration();
  const [screen, setScreen] = useState<Screen>({ name: "choose" });
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [social, setSocial] = useState<string | null>(null);
  const attempt = useRef<string | null>(null);
  const { pending, error, setError, run, cooling } = useSubmit();
  const seconds = useCountdown(screen.name === "code" ? screen.resendAt : 0);

  const methods = configuration.data?.methods;
  const email = user?.email ?? null;
  const phone = user?.phoneNumber ?? null;

  async function send(step: LoginStep): Promise<LoginResult> {
    attempt.current ??= await client.start({
      channel: "reverification",
      returnUrl: window.location.pathname + window.location.search,
    });
    try {
      return await client.step(attempt.current, step);
    } catch (issue) {
      if (
        issue instanceof AuthError &&
        (issue.code === "TRANSACTION_EXPIRED" || issue.code === "ACCESS_DENIED")
      ) {
        // That transaction cannot continue: the next try starts a new one from the methods.
        attempt.current = null;
        if (issue.code === "TRANSACTION_EXPIRED") {
          setScreen({ name: "choose" });
        }
      }
      throw issue;
    }
  }

  function handle(result: LoginResult | undefined, channel: "email" | "phone" = "email") {
    if (!result) {
      return;
    }
    if (result.status === "completed") {
      closeReverification();
    } else if (result.status === "redirect") {
      // The provider returns to this page with the new session; a return without it starts over.
      attempt.current = null;
      window.location.assign(result.url);
    } else if (result.status === "otp_sent") {
      setCode("");
      setScreen({ name: "code", channel, resendAt: Date.now() + result.resendAfter * 1000 });
    } else if (result.status === "two_factor_required") {
      setError(null);
      setScreen({ name: "factor" });
    } else {
      setError(new AuthError("AUTH_UNAVAILABLE", 503));
    }
  }

  const sendCode = (channel: "email" | "phone") =>
    run(() =>
      send(
        channel === "email"
          ? { kind: "email-otp/send", email: email! }
          : { kind: "phone-otp/send", phoneNumber: phone! },
      ),
    ).then((result) => handle(result, channel));

  const verify = (value: string) => {
    if (screen.name !== "code") {
      return;
    }
    void run(() =>
      send(
        screen.channel === "email"
          ? { kind: "email-otp/verify", email: email!, otp: value }
          : { kind: "phone-otp/verify", phoneNumber: phone!, code: value },
      ),
    ).then((result) => handle(result, screen.channel));
  };

  const passwordMethod = Boolean(methods?.password.signIn && email);
  const emailCode = Boolean(methods?.emailOtp.signIn && email);
  const phoneCode = Boolean(methods?.phoneOtp.signIn && phone);
  const providers = methods?.social.map(({ provider }) => provider) ?? [];
  const identifier = screen.name === "code" && screen.channel === "phone" ? phone : email;
  const reverify = element("reverification");

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) {
          closeReverification(new AuthError("REAUTHENTICATION_REQUIRED", 403));
        }
      }}
    >
      <DialogContent
        closeLabel={t.close}
        style={style}
        data-zaytra-element={reverify["data-zaytra-element"]}
        className={["max-w-[25rem] p-8", reverify.extra].filter(Boolean).join(" ")}
      >
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-2 text-center">
            <DialogTitle className="text-lg leading-tight font-semibold">
              {t.reverifyTitle}
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">
              {screen.name === "code"
                ? format(t.codeStepSubtitle, { identifier: identifier ?? "" })
                : t.reverifySubtitle}
            </DialogDescription>
          </div>
          {screen.name === "factor" ? (
            <FactorForm
              pending={pending}
              error={error}
              cooling={cooling}
              onVerify={(method, factorCode) =>
                void run(() => send({ kind: "two-factor/verify", method, code: factorCode })).then(
                  (result) => handle(result),
                )
              }
            />
          ) : null}
          {screen.name === "code" ? (
            <form
              className="flex flex-col gap-6"
              onSubmit={onSubmit(() => {
                const length = (screen.channel === "phone" ? methods!.phoneOtp : methods!.emailOtp)
                  .codeLength;
                if (code.length === length) {
                  verify(code);
                }
              })}
            >
              <OtpInput
                length={
                  (screen.channel === "phone" ? methods?.phoneOtp : methods?.emailOtp)
                    ?.codeLength ?? 6
                }
                value={code}
                onChange={setCode}
                onComplete={verify}
                disabled={pending}
                invalid={Boolean(error)}
                autoFocus
                label={t.codeLabel}
              />
              <ErrorMessage error={error} />
              <Button type="submit" className="w-full" loading={pending}>
                {t.continue}
              </Button>
              <Button
                variant="link"
                size="sm"
                className="mx-auto h-auto p-0"
                disabled={seconds > 0 || pending}
                onClick={() => void sendCode(screen.channel)}
              >
                {seconds > 0 ? format(t.resendCodeIn, { seconds }) : t.resendCode}
              </Button>
            </form>
          ) : null}
          {screen.name !== "choose" ? (
            <Button
              variant="link"
              size="sm"
              className="mx-auto h-auto p-0"
              disabled={pending}
              onClick={() => {
                // The transaction of this step is abandoned; another method starts a new one.
                attempt.current = null;
                setError(null);
                setScreen({ name: "choose" });
              }}
            >
              {t.useAnotherMethod}
            </Button>
          ) : null}
          {screen.name === "choose" ? (
            <>
              {passwordMethod ? (
                <form
                  className="flex flex-col gap-4"
                  onSubmit={onSubmit(() =>
                    run(() => send({ kind: "password/sign-in", email: email!, password })).then(
                      (result) => handle(result),
                    ),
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
                  />
                  <ErrorMessage
                    error={
                      error instanceof AuthError && error.code === "ACCESS_DENIED" ? null : error
                    }
                    text={
                      error instanceof AuthError && error.code === "ACCESS_DENIED"
                        ? t.reverifyMismatch
                        : undefined
                    }
                  />
                  <PrimaryButton loading={pending && social === null} disabled={cooling}>
                    {t.continue}
                  </PrimaryButton>
                </form>
              ) : (
                <ErrorMessage error={error} />
              )}
              {emailCode || phoneCode ? (
                <div className="flex flex-col gap-2">
                  {emailCode ? (
                    <Button
                      variant="link"
                      size="sm"
                      className="mx-auto h-auto p-0 whitespace-normal wrap-anywhere"
                      disabled={pending}
                      onClick={() => void sendCode("email")}
                    >
                      {format(t.reverifyWithCode, { identifier: email! })}
                    </Button>
                  ) : null}
                  {phoneCode ? (
                    <Button
                      variant="link"
                      size="sm"
                      className="mx-auto h-auto p-0 whitespace-normal wrap-anywhere"
                      disabled={pending}
                      onClick={() => void sendCode("phone")}
                    >
                      {format(t.reverifyWithCode, { identifier: phone! })}
                    </Button>
                  ) : null}
                </div>
              ) : null}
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
            </>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
