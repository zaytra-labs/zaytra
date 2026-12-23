"use client";

import { useMutation, useQuery } from "@apollo/client/react";
import { useMemo } from "react";
import type { OpsOperationsTermInput } from "@/graphql/ops-types";
import { useCommandKeys } from "@/hooks/use-command-keys";
import { useOpsFailure } from "../../shared/components/ops-error";
import {
  INSTANCE_LIMITS_QUERY,
  SET_INSTANCE_LIMITS_MUTATION,
  type InstanceLimitsQueryData,
  type SetInstanceLimitsMutationData,
  type SetInstanceLimitsMutationVariables,
} from "../graphql";

/** Limits of the whole installation with the value each one currently has. */
export function useInstanceLimits({ skip = false }: { skip?: boolean } = {}) {
  const { data, loading, error, refetch } = useQuery<InstanceLimitsQueryData>(
    INSTANCE_LIMITS_QUERY,
    { skip },
  );
  const limits = useMemo(() => {
    const state = data?.entitlementState;
    const delivered = new Map(
      (state?.services ?? [])
        .flatMap((service) => service.desired.limits)
        .map((term) => [term.key, term]),
    );
    return (state?.catalog ?? [])
      .filter((limit) => limit.scope === "instance")
      .map((limit) => ({ limit, current: delivered.get(limit.key) ?? limit.defaultTerm ?? null }));
  }, [data]);
  return { limits, loading: loading && !data, error: error ?? null, refetch };
}

export function useSetInstanceLimits() {
  const keyFor = useCommandKeys();
  const failure = useOpsFailure();
  const [mutate] = useMutation<SetInstanceLimitsMutationData, SetInstanceLimitsMutationVariables>(
    SET_INSTANCE_LIMITS_MUTATION,
    { refetchQueries: [INSTANCE_LIMITS_QUERY], awaitRefetchQueries: true },
  );
  return {
    async setInstanceLimits(terms: OpsOperationsTermInput[]) {
      const key = keyFor({ terms });
      await mutate({ variables: { terms, commandKey: key.commandKey } }).catch((error: unknown) => {
        throw failure(error);
      });
      key.settle();
    },
  };
}
