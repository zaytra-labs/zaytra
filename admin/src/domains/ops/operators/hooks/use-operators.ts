"use client";

import { NetworkStatus } from "@apollo/client";
import { useQuery } from "@apollo/client/react";
import { useState } from "react";
import { OPERATORS_QUERY, type OperatorsQueryData, type OperatorsQueryVariables } from "../graphql";

/** IAM returns operators ordered by user ID, at most this many per page. */
const PAGE_SIZE = 100;

/** Operator assignments; only an operator with `operators:manage` may list them. */
export function useOperators({ skip = false }: { skip?: boolean } = {}) {
  const { data, loading, error, refetch, fetchMore, networkStatus } = useQuery<
    OperatorsQueryData,
    OperatorsQueryVariables
  >(OPERATORS_QUERY, { skip, notifyOnNetworkStatusChange: true });
  const [exhausted, setExhausted] = useState(false);
  const operators = data?.operators ?? [];
  // A full first page may have a next one; a short page ends the list.
  const hasMore = !exhausted && operators.length >= PAGE_SIZE;
  const loadingMore = networkStatus === NetworkStatus.fetchMore;
  return {
    operators,
    hasMore,
    loading: loading && !data,
    loadingMore,
    error: error ?? null,
    refetch: () => {
      setExhausted(false);
      return refetch();
    },
    loadMore: () =>
      hasMore && !loadingMore
        ? fetchMore({
            variables: { after: operators.at(-1)!.userId },
            updateQuery: (previous, { fetchMoreResult }) => {
              if (fetchMoreResult.operators.length < PAGE_SIZE) {
                setExhausted(true);
              }
              return { operators: [...previous.operators, ...fetchMoreResult.operators] };
            },
          }).then(
            () => undefined,
            () => undefined,
          )
        : Promise.resolve(),
  };
}
