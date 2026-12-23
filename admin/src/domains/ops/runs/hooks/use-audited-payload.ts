"use client";

import { useApolloClient } from "@apollo/client/react";
import { useOpsFailure } from "../../shared/components/ops-error";
import {
  AUDITED_PAYLOAD_QUERY,
  type AuditedPayloadQueryData,
  type AuditedPayloadQueryVariables,
} from "../graphql";

/** Discloses the redacted payload of one run; every call writes an audit record. */
export function useAuditedPayload() {
  const client = useApolloClient();
  const failure = useOpsFailure();
  return {
    async disclose(id: string, reason: string) {
      const result = await client
        .query<AuditedPayloadQueryData, AuditedPayloadQueryVariables>({
          query: AUDITED_PAYLOAD_QUERY,
          variables: { id, reason },
          fetchPolicy: "no-cache",
        })
        .catch((error: unknown) => {
          throw failure(error);
        });
      if (result.error) {
        throw failure(result.error);
      }
      return result.data?.auditedPayload ?? null;
    },
  };
}
