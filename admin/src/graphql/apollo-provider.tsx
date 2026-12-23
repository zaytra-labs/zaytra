"use client";

import { ApolloNextAppProvider } from "@apollo/client-integration-nextjs";
import { useApolloClient } from "@apollo/client/react";
import { useParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { makeClient, routeContext, selectTenant } from "./apollo-client";

// The browser provider reuses its client across routes. Unmount the old observers
// and wait for pending requests and normalized data to be cleared before rendering
// the next tenant. Switching between screens in one project keeps its cache.
function WorkspaceBoundary({ children }: { children: ReactNode }) {
  const client = useApolloClient();
  const { slug = [] } = useParams<{ slug: string[] }>();
  const scope = JSON.stringify(routeContext("/" + slug.join("/")));
  const [ready, setReady] = useState<string>();
  useEffect(() => {
    if (ready === scope) {
      return;
    }
    let active = true;
    const cleared = ready === undefined ? Promise.resolve() : client.clearStore();
    void cleared.then(
      () => {
        if (active) {
          selectTenant(client.cache, JSON.parse(scope));
          setReady(scope);
        }
      },
      () => {
        if (active) {
          window.location.reload();
        }
      },
    );
    return () => {
      active = false;
    };
  }, [client, ready, scope]);
  return ready === scope ? children : null;
}

export function ApolloProvider({ children }: { children: ReactNode }) {
  return (
    <ApolloNextAppProvider makeClient={makeClient}>
      <WorkspaceBoundary>{children}</WorkspaceBoundary>
    </ApolloNextAppProvider>
  );
}
