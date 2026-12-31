// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AuthClient,
  ConfirmEmailChange,
  ForgotPassword,
  SignIn,
  SignUp,
  SignedIn,
  SignedOut,
  UserButton,
  UserProfile,
  ZaytraAuthProvider,
  safeReturnUrl,
} from "../react.js";

const configuration = {
  realm: "application",
  session: { offlineAccess: "consent", maxAge: 604800 },
  requireFirstName: true,
  emailVerificationRequired: true,
  methods: {
    password: { signIn: true, signUp: true, reset: true, minLength: 10, maxLength: 128 },
    emailOtp: { signIn: true, signUp: false, codeLength: 6 },
    phoneOtp: { signIn: false, signUp: false, codeLength: 6 },
    social: [{ provider: "google", signUp: true }],
  },
};
const user = {
  id: "user-1",
  email: "ann@example.test",
  emailVerified: true,
  name: "Ann Lee",
  firstName: "Ann",
  lastName: "Lee",
  imageUrl: null,
  phoneNumber: null,
  phoneNumberVerified: false,
};
const access = { accessToken: "a.b.c", expiresAt: Date.now() + 600000, loginId: "l".repeat(43) };

type Route = (body: Record<string, unknown>) => {
  status?: number;
  body: unknown;
  retryAfter?: number;
};

function server(routes: Record<string, Route>) {
  const calls: { path: string; body: Record<string, unknown>; headers: Headers }[] = [];
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const path = String(input).replace("/api/auth/", "");
    const body = JSON.parse(String(init?.body ?? "{}"));
    calls.push({ path, body, headers: new Headers(init?.headers) });
    const route = routes[path];
    const result = route ? route(body) : { status: 404, body: { code: "NOT_FOUND" } };
    return new Response(JSON.stringify(result.body), {
      status: result.status ?? 200,
      headers: {
        "content-type": "application/json",
        ...(result.retryAfter ? { "retry-after": String(result.retryAfter) } : {}),
      },
    });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls };
}

const signedOut: Record<string, Route> = {
  configuration: () => ({ body: configuration }),
  refresh: () => ({ status: 401, body: { code: "SIGN_IN_REQUIRED" } }),
  start: () => ({ body: { attemptId: "a".repeat(43) } }),
};

function mount(ui: React.ReactNode, routes: Record<string, Route>) {
  const api = server(routes);
  const navigate = vi.fn();
  const client = new AuthClient({ fetch: api.fetch });
  render(
    <ZaytraAuthProvider client={client} navigate={navigate} appName="Acme">
      {ui}
    </ZaytraAuthProvider>,
  );
  return { ...api, navigate, client };
}

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

describe("SignIn", () => {
  it("asks for the email, then the password, and returns to the requested page", async () => {
    window.history.replaceState(null, "", "/sign-in?redirect_url=%2Fprojects");
    const { calls, navigate } = mount(<SignIn />, {
      ...signedOut,
      step: () => ({ body: { status: "completed", ...access } }),
      user: () => ({ body: user }),
    });
    expect(await screen.findByText("Sign in to Acme")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "ann@example.test" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("Enter your password")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/projects"));
    const start = calls.find((call) => call.path === "start")!;
    expect(start.body).toEqual({ channel: "headless", returnUrl: "/projects", consent: true });
    expect(screen.queryByText(/keep you signed in on this device for up to 7 days/)).toBeNull();
    expect(start.headers.get("x-zaytra-auth")).toBe("1");
    expect(calls.find((call) => call.path === "step")!.body).toMatchObject({
      step: { kind: "password/sign-in", email: "ann@example.test", password: "secret-password" },
    });
  });

  it("shows a localized error and keeps the attempt after a wrong password", async () => {
    const { calls } = mount(<SignIn initialEmail="ann@example.test" />, {
      ...signedOut,
      step: () => ({ status: 400, body: { code: "INVALID_CREDENTIALS" } }),
    });
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    fireEvent.change(await screen.findByLabelText("Password"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText(/Incorrect email, password or code/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(calls.filter((call) => call.path === "step")).toHaveLength(2));
    expect(calls.filter((call) => call.path === "start")).toHaveLength(1);
  });

  it("switches to an email code and verifies it", async () => {
    const { calls, navigate } = mount(<SignIn initialEmail="ann@example.test" />, {
      ...signedOut,
      step: ({ step }) =>
        (step as { kind: string }).kind === "email-otp/send"
          ? { body: { status: "otp_sent", resendAfter: 30, expiresIn: 300 } }
          : { body: { status: "completed", ...access } },
      user: () => ({ body: user }),
    });
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    fireEvent.click(await screen.findByText("Email code to ann@example.test"));
    expect(await screen.findByText("Check your email")).toBeTruthy();
    const digits = screen.getAllByLabelText(/^Verification code \d$/);
    expect(digits).toHaveLength(6);
    fireEvent.paste(digits[0]!, { clipboardData: { getData: () => "123456" } });
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/"));
    expect(calls.find((call) => call.path === "step" && call.body.step)?.body).toBeTruthy();
    expect(
      calls.some(
        (call) =>
          call.path === "step" &&
          (call.body.step as { kind: string }).kind === "email-otp/verify" &&
          (call.body.step as { otp: string }).otp === "123456",
      ),
    ).toBe(true);
  });

  it("explains a failed social sign-in from the page address", async () => {
    window.history.replaceState(null, "", "/sign-in?error=account_not_linked");
    mount(<SignIn />, signedOut);
    expect(await screen.findByText(/already exists/)).toBeTruthy();
  });
});

describe("SignUp", () => {
  it("validates the password length locally and asks to verify the email", async () => {
    const { calls } = mount(<SignUp />, {
      ...signedOut,
      step: () => ({ body: { status: "verification_required", method: "link" } }),
    });
    fireEvent.change(await screen.findByLabelText("First name"), { target: { value: "Ann" } });
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "ann@example.test" },
    });
    const password = screen.getByLabelText("Password");
    fireEvent.change(password, { target: { value: "short" } });
    fireEvent.submit(password.closest("form")!);
    expect(await screen.findByText(/10 or more characters/)).toBeTruthy();
    expect(calls.some((call) => call.path === "step")).toBe(false);
    fireEvent.change(password, { target: { value: "long-enough-password" } });
    fireEvent.submit(password.closest("form")!);
    expect(await screen.findByText("Verify your email")).toBeTruthy();
    expect(calls.find((call) => call.path === "step")!.body).toMatchObject({
      step: { kind: "password/sign-up", firstName: "Ann", email: "ann@example.test" },
    });
  });
});

describe("session components", () => {
  it("restores the session and shows the user menu only when signed in", async () => {
    mount(
      <>
        <SignedIn>inside</SignedIn>
        <SignedOut>outside</SignedOut>
        <UserButton />
      </>,
      {
        refresh: () => ({ body: access }),
        user: () => ({ body: user }),
      },
    );
    expect(await screen.findByText("inside")).toBeTruthy();
    expect(screen.queryByText("outside")).toBeNull();
    expect(screen.getByRole("button", { name: "Open user menu" })).toBeTruthy();
    expect(screen.getByText("AL")).toBeTruthy();
  });

  it("signs out and broadcasts the change", async () => {
    const { client, calls } = mount(<SignedOut>outside</SignedOut>, {
      refresh: () => ({ body: access }),
      user: () => ({ body: user }),
      logout: () => ({ body: { status: "logged_out" } }),
    });
    await waitFor(() => expect(client.getSnapshot().status).toBe("signed-in"));
    await act(() => client.signOut());
    expect(await screen.findByText("outside")).toBeTruthy();
    expect(calls.find((call) => call.path === "logout")!.body).toEqual({
      loginId: access.loginId,
    });
  });
});

describe("AuthClient", () => {
  it("shares one refresh between concurrent token requests", async () => {
    let refreshes = 0;
    const api = server({
      refresh: () => {
        refreshes += 1;
        return { body: { ...access, expiresAt: Date.now() + 600000 } };
      },
    });
    const client = new AuthClient({ fetch: api.fetch });
    const tokens = await Promise.all([client.getToken(), client.getToken(), client.getToken()]);
    expect(tokens).toEqual(["a.b.c", "a.b.c", "a.b.c"]);
    expect(refreshes).toBe(1);
  });

  it("retries an account call once after the access token expired", async () => {
    let attempts = 0;
    const api = server({
      refresh: () => ({ body: { ...access, expiresAt: Date.now() + 600000 } }),
      "account/sessions": () =>
        ++attempts === 1
          ? { status: 401, body: { code: "TOKEN_EXPIRED" } }
          : { body: { sessions: [] } },
    });
    const client = new AuthClient({ fetch: api.fetch });
    expect(await client.account("sessions")).toEqual({ sessions: [] });
    expect(attempts).toBe(2);
  });
});

describe("two-step verification", () => {
  it("SC-f8ui confirms enrollment with TOTP and starts a fresh sign-in before granting access", async () => {
    const responses = [
      {
        status: "two_factor_setup_required",
        totpURI: "otpauth://totp/Zaytra?secret=JBSWY3DPEHPK3PXP",
        backupCodes: ["setup-recovery-code"],
      },
      { status: "sign_in_required" },
      { status: "two_factor_required" },
      { status: "completed", ...access },
    ];
    const { calls, navigate } = mount(<SignIn initialEmail="ann@example.test" />, {
      ...signedOut,
      step: () => ({ body: responses.shift()! }),
      user: () => ({ body: user }),
    });
    const passwordStep = async () => {
      fireEvent.change(await screen.findByLabelText("Password"), {
        target: { value: "private-password" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    };
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    await passwordStep();
    expect(await screen.findByText("JBSWY3DPEHPK3PXP")).toBeTruthy();
    expect(screen.getByText("setup-recovery-code")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Use a backup code" })).toBeNull();
    "123456".split("").forEach((digit, index) =>
      fireEvent.change(screen.getByLabelText("Verification code " + (index + 1)), {
        target: { value: digit },
      }),
    );
    await screen.findByText(/Authenticator confirmed/);
    expect(screen.queryByText("setup-recovery-code")).toBeNull();
    expect(navigate).not.toHaveBeenCalled();
    await passwordStep();
    fireEvent.click(await screen.findByRole("button", { name: "Use a backup code" }));
    fireEvent.change(screen.getByLabelText("Backup code"), {
      target: { value: "single-use-code" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/"));
    expect(calls.filter((call) => call.path === "start")).toHaveLength(2);
    expect(calls.filter((call) => call.path === "step")[1]!.body.step).toEqual({
      kind: "two-factor/verify",
      method: "totp",
      code: "123456",
    });
  });

  it("SC-ea79 asks for the second factor after the password and accepts a backup code", async () => {
    let steps = 0;
    const { calls, navigate } = mount(<SignIn initialEmail="ann@example.test" />, {
      ...signedOut,
      step: () =>
        ++steps === 1
          ? { body: { status: "two_factor_required" } }
          : { body: { status: "completed", ...access } },
      user: () => ({ body: user }),
    });
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    fireEvent.change(await screen.findByLabelText("Password"), {
      target: { value: "secret-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("Two-step verification")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use a backup code" }));
    fireEvent.change(screen.getByLabelText("Backup code"), { target: { value: " ab12-cd34 " } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/"));
    const sent = calls.filter((call) => call.path === "step").map((call) => call.body.step);
    expect(sent[1]).toEqual({ kind: "two-factor/verify", method: "backup", code: "ab12-cd34" });
    expect(calls.filter((call) => call.path === "start")).toHaveLength(1);
  });
});

describe("social sign-in", () => {
  it("SC-a5p1 SC-ea78 starts a fresh attempt after a provider redirect and waits for the retry delay", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign, search: "", pathname: "/sign-in" });
    let steps = 0;
    const { calls } = mount(<SignIn />, {
      ...signedOut,
      start: () => ({ body: { attemptId: String(calls.length).padStart(43, "a") } }),
      step: () =>
        ++steps === 1
          ? { body: { status: "redirect", url: "https://iam.example.test/launch" } }
          : { status: 429, body: { code: "RATE_LIMITED" }, retryAfter: 1 },
    });
    const google = await screen.findByRole("button", { name: "Continue with Google" });
    fireEvent.click(google);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://iam.example.test/launch"));
    fireEvent.click(google);
    expect(await screen.findByText(/Try again in 1 s\./)).toBeTruthy();
    expect((google as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect((google as HTMLButtonElement).disabled).toBe(false), {
      timeout: 2500,
    });
    const attempts = calls
      .filter((call) => call.path === "step")
      .map((call) => call.body.attemptId);
    expect(new Set(attempts).size).toBe(2);
    vi.unstubAllGlobals();
  });
});

describe("appearance", () => {
  it("adds element classes and theme variables", async () => {
    const api = server(signedOut);
    render(
      <ZaytraAuthProvider
        client={new AuthClient({ fetch: api.fetch })}
        navigate={vi.fn()}
        appName="Acme"
        appearance={{
          variables: { colorPrimary: "oklch(0.5 0.2 260)" },
          elements: { primaryButton: "brand-button", card: "brand-card" },
        }}
      >
        <SignIn />
      </ZaytraAuthProvider>,
    );
    const button = await screen.findByRole("button", { name: "Continue" });
    expect(button.className).toContain("brand-button");
    expect(button.getAttribute("data-zaytra-element")).toBe("primaryButton");
    const card = button.closest('[data-zaytra-element="card"]') as HTMLElement;
    expect(card.className).toContain("brand-card");
    expect(card.style.getPropertyValue("--primary")).toBe("oklch(0.5 0.2 260)");
  });
});

describe("UserProfile", () => {
  it("SC-ea76 adds the host's pages and hides built-in ones", async () => {
    mount(
      <UserProfile hiddenPages={["account"]} defaultPage="billing">
        <UserProfile.Page label="Billing" url="billing">
          <p>Your plan</p>
        </UserProfile.Page>
      </UserProfile>,
      {
        configuration: () => ({ body: configuration }),
        refresh: () => ({ body: access }),
        user: () => ({ body: user }),
        "account/sessions": () => ({ body: { sessions: [] } }),
        "account/connections": () => ({ body: { connections: [], available: [] } }),
      },
    );
    expect(await screen.findByText("Your plan")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Profile" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Security" }));
    expect(screen.queryByText("Your plan")).toBeNull();
  });
});

describe("reverification", () => {
  it("SC-8qs6 SC-ea73 confirms the identity in place and leaves the repeated decision to the user", async () => {
    let updates = 0;
    const renewed = { ...access, accessToken: "d.e.f", loginId: "n".repeat(43) };
    const { client, calls } = mount(<p>page</p>, {
      configuration: () => ({ body: configuration }),
      refresh: () => ({ body: access }),
      user: () => ({ body: user }),
      start: () => ({ body: { attemptId: "r".repeat(43) } }),
      step: () => ({ body: { status: "completed", ...renewed } }),
      "account/profile/update": () =>
        ++updates === 1
          ? { status: 403, body: { code: "REAUTHENTICATION_REQUIRED" } }
          : { body: { status: "profile_updated" } },
    });
    await waitFor(() => expect(client.getSnapshot().status).toBe("signed-in"));
    const generation = client.getSnapshot().generation;
    const first = client.account("profile/update", { firstName: "Anna", lastName: null });
    expect(await screen.findByText("Verify it's you")).toBeTruthy();
    fireEvent.change(await screen.findByLabelText("Password"), {
      target: { value: "secret-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await expect(first).rejects.toMatchObject({ code: "REVERIFIED" });
    expect(calls.find((call) => call.path === "start")!.body).toMatchObject({
      channel: "reverification",
    });
    // The declined command is not sent again on its own.
    expect(calls.filter((call) => call.path === "account/profile/update")).toHaveLength(1);
    // The same user stays signed in: no new generation, no reload of the page state.
    expect(client.getSnapshot()).toMatchObject({ status: "signed-in", generation });
    await waitFor(() => expect(screen.queryByText("Verify it's you")).toBeNull());
    expect(await client.account("profile/update", { firstName: "Anna", lastName: null })).toEqual({
      status: "profile_updated",
    });
    const repeated = calls.filter((call) => call.path === "account/profile/update");
    expect(repeated[1]!.headers.get("authorization")).toBe("Bearer d.e.f");
  });

  it("SC-ea75 rejects the action when the user closes the dialog", async () => {
    const { client } = mount(<p>page</p>, {
      configuration: () => ({ body: configuration }),
      refresh: () => ({ body: access }),
      user: () => ({ body: user }),
      "account/profile/update": () => ({
        status: 403,
        body: { code: "REAUTHENTICATION_REQUIRED" },
      }),
    });
    await waitFor(() => expect(client.getSnapshot().status).toBe("signed-in"));
    const pending = client.account("profile/update", { firstName: "Anna", lastName: null });
    fireEvent.click(await screen.findByRole("button", { name: "Close" }));
    await expect(pending).rejects.toMatchObject({ code: "REAUTHENTICATION_REQUIRED" });
  });
});

describe("reverification dialog", () => {
  const signedIn = {
    configuration: () => ({ body: configuration }),
    refresh: () => ({ body: access }),
    user: () => ({ body: user }),
  };

  it("closes and rejects the action when the user signs out meanwhile", async () => {
    const { client } = mount(<p>page</p>, {
      ...signedIn,
      logout: () => ({ body: { status: "logged_out" } }),
      "account/profile/update": () => ({
        status: 403,
        body: { code: "REAUTHENTICATION_REQUIRED" },
      }),
    });
    await waitFor(() => expect(client.getSnapshot().status).toBe("signed-in"));
    const outcome = client
      .account("profile/update", { firstName: "Anna", lastName: null })
      .catch((error: unknown) => error);
    expect(await screen.findByText("Verify it's you")).toBeTruthy();
    await act(() => client.signOut());
    expect(await outcome).toMatchObject({ code: "SIGN_IN_REQUIRED" });
    await waitFor(() => expect(screen.queryByText("Verify it's you")).toBeNull());
  });

  it("starts a new transaction after the previous one expired", async () => {
    let steps = 0;
    const { client, calls } = mount(<p>page</p>, {
      ...signedIn,
      start: () => ({ body: { attemptId: (steps === 0 ? "r" : "s").repeat(43) } }),
      step: () =>
        ++steps === 1
          ? { status: 410, body: { code: "TRANSACTION_EXPIRED" } }
          : { body: { status: "completed", ...access } },
      "account/profile/update": () => ({
        status: 403,
        body: { code: "REAUTHENTICATION_REQUIRED" },
      }),
    });
    await waitFor(() => expect(client.getSnapshot().status).toBe("signed-in"));
    const pending = client.account("profile/update", { firstName: "Anna", lastName: null });
    for (let round = 0; round < 2; round += 1) {
      fireEvent.change(await screen.findByLabelText("Password"), {
        target: { value: "secret-password" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
      if (round === 0) {
        expect(await screen.findByText(/expired/i)).toBeTruthy();
      }
    }
    await expect(pending).rejects.toMatchObject({ code: "REVERIFIED" });
    const stepped = calls.filter((call) => call.path === "step").map((call) => call.body.attemptId);
    expect(stepped).toEqual(["r".repeat(43), "s".repeat(43)]);
    expect(calls.filter((call) => call.path === "start")).toHaveLength(2);
  });
});

describe("UserProfile states", () => {
  it("explains a missing session instead of loading forever", async () => {
    mount(<UserProfile />, signedOut);
    expect(await screen.findByText("Your session has ended. Sign in again.")).toBeTruthy();
  });

  it("SC-ea79 turns on two-step verification with the password and a code, then signs out", async () => {
    const { calls, navigate, client } = mount(<UserProfile defaultPage="security" />, {
      configuration: () => ({ body: { ...configuration, realm: "platform" } }),
      refresh: () => ({ body: access }),
      user: () => ({ body: user }),
      "account/sessions": () => ({
        body: {
          sessions: [],
          canChangePassword: true,
          canSetPassword: false,
          twoFactorEnabled: false,
        },
      }),
      "account/two-factor/enable": () => ({
        body: {
          totpURI: "otpauth://totp/Acme:ann?secret=JBSWY3DPEHPK3PXP&issuer=Acme",
          backupCodes: ["backup-one", "backup-two"],
        },
      }),
      "account/two-factor/confirm": () => ({ body: { status: "two_factor_enabled" } }),
    });
    fireEvent.click(await screen.findByRole("button", { name: "Turn on" }));
    fireEvent.change(screen.getByLabelText("Current password"), {
      target: { value: "secret-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    expect(await screen.findByText("JBSWY3DPEHPK3PXP")).toBeTruthy();
    expect(screen.getByText(/backup-one/)).toBeTruthy();
    "123456".split("").forEach((digit, index) =>
      fireEvent.change(screen.getByLabelText("Verification code " + (index + 1)), {
        target: { value: digit },
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm and turn on" }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/"));
    expect(calls.find((call) => call.path === "account/two-factor/enable")!.body).toEqual({
      password: "secret-password",
    });
    expect(calls.find((call) => call.path === "account/two-factor/confirm")!.body).toEqual({
      code: "123456",
    });
    // IAM ended every session of the user: this page is signed out too.
    expect(client.getSnapshot().status).toBe("signed-out");
  });
});

describe("recovery pages", () => {
  it("requests a reset link in a recovery attempt", async () => {
    const { calls } = mount(<ForgotPassword />, {
      ...signedOut,
      step: () => ({ body: { status: "reset_link_sent" } }),
    });
    fireEvent.change(await screen.findByLabelText("Email address"), {
      target: { value: "ann@example.test" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByText("Check your email")).toBeTruthy();
    expect(calls.find((call) => call.path === "start")!.body).toMatchObject({
      channel: "recovery",
    });
    expect(calls.find((call) => call.path === "step")!.body).toMatchObject({
      step: { kind: "password/forgot", email: "ann@example.test" },
    });
  });

  it("confirms an email change and reloads the user", async () => {
    let users = 0;
    const { calls } = mount(<ConfirmEmailChange />, {
      refresh: () => ({ body: access }),
      user: () => ({ body: ++users === 1 ? user : { ...user, email: "new@example.test" } }),
      "account/email/confirm": () => ({ body: { status: "email_changed" } }),
    });
    fireEvent.click(await screen.findByRole("button", { name: "Confirm email" }));
    expect(await screen.findByText("Email updated")).toBeTruthy();
    expect(calls.filter((call) => call.path === "user")).toHaveLength(2);
  });
});

describe("safeReturnUrl", () => {
  it("keeps local paths and rejects everything else", () => {
    expect(safeReturnUrl("/projects?tab=1#x")).toBe("/projects?tab=1#x");
    for (const value of [
      "//evil.test",
      "https://evil.test",
      "/\\evil.test",
      "/%2F%2Fevil.test",
      "/sign-in",
      "/api/auth/logout",
      "javascript:alert(1)",
      "",
    ]) {
      expect(safeReturnUrl(value, "/home")).toBe("/home");
    }
  });
});
