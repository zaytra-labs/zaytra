"use client";

import { useMutation } from "@apollo/client/react";
import { useOpsFailure } from "../../shared/components/ops-error";
import { TEST_SYSTEM_MAIL_MUTATION, type TestSystemMailMutationData } from "../graphql";

/** Sends a test message to the signed-in operator through the system mail. */
export function useTestSystemMail() {
  const failure = useOpsFailure();
  const [mutate, { loading }] = useMutation<TestSystemMailMutationData>(TEST_SYSTEM_MAIL_MUTATION);
  return {
    loading,
    async sendTestMail() {
      await mutate().catch((error: unknown) => {
        throw failure(error);
      });
    },
  };
}
