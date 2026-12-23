import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ConfirmEmailChange,
  ForgotPassword,
  ResetPassword,
  SignIn,
  SignUp,
  UserButton,
  UserProfile,
  VerifyEmail,
  ZaytraAuthProvider,
} from "../react.js";

describe("server rendering", () => {
  it("renders every component without a browser", () => {
    expect(typeof window).toBe("undefined");
    for (const Component of [
      SignIn,
      SignUp,
      ForgotPassword,
      ResetPassword,
      VerifyEmail,
      ConfirmEmailChange,
      UserProfile,
      UserButton,
    ]) {
      const html = renderToString(
        <ZaytraAuthProvider appName="Acme">
          <Component />
        </ZaytraAuthProvider>,
      );
      expect(typeof html).toBe("string");
    }
  });
});
