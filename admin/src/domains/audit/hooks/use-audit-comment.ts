"use client";

import { useCallback } from "react";
import { useMutation } from "@apollo/client/react";
import {
  AUDIT_COMMENT_CREATE_MUTATION,
  type AuditCommentCreateMutationData,
  type AuditCommentCreateMutationVariables,
} from "../graphql";

export function useAuditComment() {
  const [mutate, { loading, error, reset }] = useMutation<
    AuditCommentCreateMutationData,
    AuditCommentCreateMutationVariables
  >(AUDIT_COMMENT_CREATE_MUTATION, {
    awaitRefetchQueries: true,
  });

  const createComment = useCallback(
    async (input: AuditCommentCreateMutationVariables["input"]) => {
      const result = await mutate({ variables: { input } });
      return result.data?.auditMutation.commentCreate ?? { comment: null, userErrors: [] };
    },
    [mutate],
  );

  return { createComment, loading, error: error ?? null, reset };
}
