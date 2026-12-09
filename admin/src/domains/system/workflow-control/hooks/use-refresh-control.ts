"use client";
import { useApolloClient } from "@apollo/client/react";
import { useCallback } from "react";

export function useRefreshControl() {
  const client = useApolloClient();
  return useCallback(() => {
    const queries = [...client.getObservableQueries("active").values()].filter((query) =>
      query.queryName?.startsWith("WorkflowControl"),
    );
    return Promise.all(
      queries.map((query) =>
        client.query({
          query: query.options.query,
          variables: query.options.variables,
          context: query.options.context,
          fetchPolicy: "network-only",
        }),
      ),
    );
  }, [client]);
}
