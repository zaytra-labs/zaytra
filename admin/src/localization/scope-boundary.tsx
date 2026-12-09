"use client";

import { Component, createContext, Suspense, use, useContext, type ReactNode } from "react";
import { Button, Result, Spin } from "antd";
import { IntlContext, IntlProvider } from "react-intl";
import { CatalogLoadError, loadMessages, retryFailedCatalogs } from "./catalog-cache";

export const AdminLocaleContext = createContext("en");
const ScopeContext = createContext<readonly string[]>([]);
const ScopeFallbackContext = createContext<ReactNode>(<Spin fullscreen />);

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
    <Result
      status="error"
      title={text(LOAD_FAILED_KEY, "Unable to load translations")}
      extra={<Button onClick={onRetry}>{text(RETRY_KEY, "Retry")}</Button>}
    />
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
  const nestedFallback = fallback === undefined ? inheritedFallback : <Spin />;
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
