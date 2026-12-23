// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FormattedMessage } from "react-intl";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { resolveLocale } from "./locale-resolution";
import { AdminLocaleContext, IntlScopeBoundary } from "./scope-boundary";

const { catalogLoaders, localeMetadata } = vi.hoisted(() => {
  const scopes = ["core", "navigation", "system", "profile", "workspace", "media", "auth"];
  /** Every scope has two messages, and the Ukrainian package translates only the first one. */
  const load = (locale: string, scope: string) =>
    vi.fn(async () => ({
      default: {
        [`${scope}.first`]: `${locale} ${scope}`,
        ...(locale === "en" ? { [`${scope}.second`]: `en ${scope} fallback` } : {}),
      },
    }));
  const loaders = (locale: string) =>
    Object.fromEntries(scopes.map((scope) => [scope, load(locale, scope)]));
  const metadata = (locale: string) => ({ locale, name: locale, direction: "ltr", scopes });
  return {
    catalogLoaders: { en: loaders("en"), uk: loaders("uk") },
    localeMetadata: { en: metadata("en"), uk: metadata("uk") },
  };
});
vi.mock("./generated/catalog-loaders", () => ({ catalogLoaders, localeMetadata }));
vi.mock("@/ui-kit/fullscreen-spinner", () => ({ FullscreenSpinner: () => <i>loading</i> }));
vi.mock("zaytra/admin", () => ({
  Button: ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
    <button onClick={onClick}>{children}</button>
  ),
  Spinner: () => <i>loading</i>,
}));

let element: HTMLDivElement;
let root: Root;
beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});
beforeEach(() => {
  element = document.createElement("div");
  document.body.append(element);
  root = createRoot(element);
});
afterEach(() => {
  act(() => root.unmount());
  element.remove();
});

function Screen({ scope }: { scope: string }) {
  return (
    <IntlScopeBoundary scopes={[scope]}>
      <p>
        <FormattedMessage id={`${scope}.first`} />, <FormattedMessage id={`${scope}.second`} />
      </p>
    </IntlScopeBoundary>
  );
}
const show = (locale: string, screens: ReactNode) =>
  act(async () =>
    root.render(
      <AdminLocaleContext.Provider value={locale}>{screens}</AdminLocaleContext.Provider>,
    ),
  );
const texts = () => [...element.querySelectorAll("p")].map((item) => item.textContent);

it("SC-lc11: English completes a partial translation, also for a missing regional variant", async () => {
  const { locale } = resolveLocale("uk-UA");
  expect(locale).toBe("uk");
  expect(resolveLocale("fr-CA").locale).toBe("en");
  await show(locale, <Screen scope="workspace" />);
  expect(texts()).toEqual(["uk workspace, en workspace fallback"]);
});

it("SC-lc12: a loaded area is reused, and a new language updates the screen and the open window", async () => {
  let deliver = () => {};
  const { system } = catalogLoaders.en;
  const load = system!.getMockImplementation()!;
  system!.mockImplementationOnce(async () => {
    await new Promise<void>((resolve) => (deliver = resolve));
    return load();
  });
  const notifications = <Screen key="notifications" scope="system" />;
  await show("en", notifications);
  expect(element.textContent).toBe("loading");
  await act(async () => deliver());
  expect(texts()).toEqual(["en system, en system fallback"]);

  await show("en", <Screen key="settings" scope="profile" />);
  expect(texts()).toEqual(["en profile, en profile fallback"]);
  const window = <Screen key="window" scope="auth" />;
  await show("en", [notifications, window]);
  expect(texts()).toEqual(["en system, en system fallback", "en auth, en auth fallback"]);
  expect(system).toHaveBeenCalledTimes(1);

  await show("uk", [notifications, window]);
  expect(texts()).toEqual(["uk system, en system fallback", "uk auth, en auth fallback"]);
  expect(system).toHaveBeenCalledTimes(1);
});

it("SC-lc14: a failed load offers a retry and never shows message IDs", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  catalogLoaders.uk.media!.mockRejectedValueOnce(new Error("Failed to fetch"));
  await show("uk", <Screen scope="media" />);
  expect(element.querySelector("[role=alert]")).not.toBeNull();
  expect(element.textContent).toBe("Unable to load translationsRetry");

  await act(async () => element.querySelector("button")!.click());
  expect(texts()).toEqual(["uk media, en media fallback"]);
  expect(element.querySelector("[role=alert]")).toBeNull();
  log.mockRestore();
});
