"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";
import { FormattedMessage } from "react-intl";
import { ErrorState } from "zaytra/admin";

interface Props {
  /** Extension key for the log and the error message. */
  extensionKey: string;
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  error: Error | null;
}

/** A render error in an extension module does not break the shell page. */
export class ExtensionBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[AdminExtensions] Remote render failed", {
      extensionKey: this.props.extensionKey,
      error,
      componentStack: info.componentStack,
    });
  }

  render() {
    if (this.state.error) {
      return (
        <>
          <ErrorState
            testId="app-runtime-error"
            title={
              <FormattedMessage
                id="admin.apps.runtime.appRuntimeBoundary.renderFailed"
                values={{ appCode: this.props.extensionKey }}
              />
            }
            description={this.state.error.message}
            onRetry={() => this.setState({ error: null })}
          />
          {this.props.fallback}
        </>
      );
    }
    return this.props.children;
  }
}
