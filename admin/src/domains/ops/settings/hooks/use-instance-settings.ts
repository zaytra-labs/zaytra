"use client";

import { useMutation, useQuery } from "@apollo/client/react";
import { useEffect } from "react";
import type { OpsInstanceSettingsInput } from "@/graphql/ops-types";
import { useCommandKeys } from "@/hooks/use-command-keys";
import { useOpsFailure } from "../../shared/components/ops-error";
import {
  INSTANCE_SETTINGS_QUERY,
  SET_MAINTENANCE_MUTATION,
  UPDATE_INSTANCE_SETTINGS_MUTATION,
  type InstanceSettingsQueryData,
  type SetMaintenanceMutationData,
  type SetMaintenanceMutationVariables,
  type UpdateInstanceSettingsMutationData,
  type UpdateInstanceSettingsMutationVariables,
} from "../graphql";

/** Desired instance policy and the revision every runtime has installed. */
export function useInstanceSettings({ skip = false }: { skip?: boolean } = {}) {
  const { data, loading, error, refetch, startPolling, stopPolling } =
    useQuery<InstanceSettingsQueryData>(INSTANCE_SETTINGS_QUERY, { skip });
  const state = data?.instanceSettings ?? null;
  const applying = !!state && !state.error && state.installed?.revision !== state.desired.revision;
  // The runtimes confirm a saved change later, so follow it until they do.
  useEffect(() => {
    if (!applying) {
      return;
    }
    startPolling(2_000);
    return stopPolling;
  }, [applying, startPolling, stopPolling]);
  return {
    state,
    loading: loading && !data,
    error: error ?? null,
    refetch,
  };
}

const options = { refetchQueries: [INSTANCE_SETTINGS_QUERY], awaitRefetchQueries: true };

export function useUpdateInstanceSettings() {
  const keyFor = useCommandKeys();
  const failure = useOpsFailure();
  const [mutate] = useMutation<
    UpdateInstanceSettingsMutationData,
    UpdateInstanceSettingsMutationVariables
  >(UPDATE_INSTANCE_SETTINGS_MUTATION, options);
  return {
    async updateSettings(settings: OpsInstanceSettingsInput) {
      const key = keyFor({ settings });
      await mutate({ variables: { settings, commandKey: key.commandKey } }).catch(
        (error: unknown) => {
          throw failure(error);
        },
      );
      key.settle();
    },
  };
}

export function useSetMaintenance() {
  const keyFor = useCommandKeys();
  const failure = useOpsFailure();
  const [mutate] = useMutation<SetMaintenanceMutationData, SetMaintenanceMutationVariables>(
    SET_MAINTENANCE_MUTATION,
    options,
  );
  return {
    async setMaintenance(maintenance: boolean, banner: string) {
      const key = keyFor({ maintenance, banner });
      await mutate({ variables: { maintenance, banner, commandKey: key.commandKey } }).catch(
        (error: unknown) => {
          throw failure(error);
        },
      );
      key.settle();
    },
  };
}
