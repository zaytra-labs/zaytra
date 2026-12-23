/**
 * @e2eScope Appearance
 * @e2e UI-shlc — Load the texts of a language again after a failure
 */
"use client";

import { Component, createContext, Suspense, use, useContext, type ReactNode } from "react";
import { LuCircleX } from "react-icons/lu";
import { IntlContext, IntlProvider } from "react-intl";
import { CatalogLoadError, loadMessages, retryFailedCatalogs } from "./catalog-cache";
import { Button, Spinner } from "zaytra/admin";
import { FullscreenSpinner } from "@/ui-kit/fullscreen-spinner";

export const AdminLocaleContext = createContext("en");
const ScopeContext = createContext<readonly string[]>([]);
const ScopeFallbackContext = createContext<ReactNode>(<FullscreenSpinner />);

class CatalogErrorBoundary extends Component<
  { children: ReactNode; request: string },
  { error: boolean; request: string }
> {
  state = { error: false, request: this.props.request };

  static getDerivedStateFromError(error: unknown) {
    if (!(error instanceof CatalogLoadError)) {
      throw error;
    }
    return { error: true };
  }

  static getDerivedStateFromProps(props: { request: string }, state: { request: string }) {
    return props.request !== state.request ? { error: false, request: props.request } : null;
  }

  render() {
    if (!this.state.error) {
      return this.props.children;
    }
    return (
      <CatalogLoadFailure
        onRetry={() => {
          retryFailedCatalogs();
          this.setState({ error: false });
        }}
      />
    );
  }
}

const LOAD_FAILED_KEY = "admin.core.localization.loadFailed";
const RETRY_KEY = "admin.core.errorState.retry";

/**
 * Catalog load failure screen. The intl provider may be missing (or may lack the core, if loading
 * `core` itself failed), so the English text remains a hard fallback.
 */
function CatalogLoadFailure({ onRetry }: { onRetry: () => void }) {
  const intl = useContext(IntlContext);
  const text = (id: string, fallback: string) =>
    intl?.messages[id] ? intl.formatMessage({ id }) : fallback;

  return (
    <div role="alert" className="flex flex-col items-center px-8 py-12 text-center">
      <LuCircleX className="mb-6 size-18 text-destructive" aria-hidden />
      <div className="text-2xl leading-[1.33] text-foreground">
        {text(LOAD_FAILED_KEY, "Unable to load translations")}
      </div>
      <div className="mt-6">
        <Button variant="outline" type="button" onClick={onRetry}>
          {text(RETRY_KEY, "Retry")}
        </Button>
      </div>
    </div>
  );
}

function ScopeMessages({
  locale,
  scopes,
  children,
}: {
  locale: string;
  scopes: readonly string[];
  children: ReactNode;
}) {
  const messages = use(loadMessages(locale, scopes));
  return (
    <ScopeContext.Provider value={scopes}>
      <IntlProvider
        locale={locale}
        defaultLocale="en"
        messages={messages}
        fallbackOnEmptyString={false}
      >
        {children}
      </IntlProvider>
    </ScopeContext.Provider>
  );
}

export function IntlScopeBoundary({
  scopes,
  children,
  fallback,
}: {
  scopes: readonly string[];
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const locale = useContext(AdminLocaleContext);
  const inherited = useContext(ScopeContext);
  const inheritedFallback = useContext(ScopeFallbackContext);
  const loadingFallback = fallback === undefined ? inheritedFallback : fallback;
  // Nested scopes show only an indicator, without repeating the modal frame.
  const nestedFallback =
    fallback === undefined ? (
      inheritedFallback
    ) : (
      <Spinner className="size-5 text-muted-foreground" />
    );
  const active = [...new Set([...inherited, ...scopes])].sort();
  return (
    <ScopeFallbackContext.Provider value={nestedFallback}>
      <CatalogErrorBoundary request={JSON.stringify([locale, active])}>
        <Suspense fallback={loadingFallback}>
          <ScopeMessages locale={locale} scopes={active}>
            {children}
          </ScopeMessages>
        </Suspense>
      </CatalogErrorBoundary>
    </ScopeFallbackContext.Provider>
  );
}
