"use client";

import { useMutation, useQuery } from "@apollo/client/react";
import { useCommandKeys } from "@/hooks/use-command-keys";
import { useOpsFailure } from "../../shared/components/ops-error";
import {
  INSTANCE_NOTICES_QUERY,
  SCHEDULE_INSTANCE_NOTICE_MUTATION,
  type InstanceNoticesQueryData,
  type ScheduleInstanceNoticeMutationData,
  type ScheduleInstanceNoticeMutationVariables,
} from "../graphql";

export function useInstanceNotices({ skip = false }: { skip?: boolean } = {}) {
  const { data, loading, error, refetch } = useQuery<InstanceNoticesQueryData>(
    INSTANCE_NOTICES_QUERY,
    { skip },
  );
  return {
    notices: data?.instanceNotices ?? [],
    loading: loading && !data,
    error: error ?? null,
    refetch,
  };
}

export interface ScheduleNoticeInput {
  subject: string;
  text: string;
  /** ISO time. */
  sendAt: string;
}

export function useScheduleNotice() {
  const keyFor = useCommandKeys();
  const failure = useOpsFailure();
  const [mutate] = useMutation<
    ScheduleInstanceNoticeMutationData,
    ScheduleInstanceNoticeMutationVariables
  >(SCHEDULE_INSTANCE_NOTICE_MUTATION, {
    refetchQueries: [INSTANCE_NOTICES_QUERY],
    awaitRefetchQueries: true,
  });
  return {
    async scheduleNotice(input: ScheduleNoticeInput) {
      const key = keyFor({ notice: input });
      await mutate({ variables: { ...input, commandKey: key.commandKey } }).catch(
        (error: unknown) => {
          throw failure(error);
        },
      );
      key.settle();
    },
  };
}
