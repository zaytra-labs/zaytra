"use client";
import { useRef, useState } from "react";
import { useMutation } from "@apollo/client/react";
import { CombinedGraphQLErrors } from "@apollo/client/errors";
import {
  CANCEL_MUTATION,
  RESUME_MUTATION,
  FORK_MUTATION,
  RECOVER_MUTATION,
} from "../graphql/mutations";
import type { CommandData, CommandRequest } from "../graphql/operation-types";

export function useCommand() {
  const [cancel] = useMutation<CommandData>(CANCEL_MUTATION);
  const [resume] = useMutation<CommandData>(RESUME_MUTATION);
  const [fork] = useMutation<CommandData>(FORK_MUTATION);
  const [recover] = useMutation<CommandData>(RECOVER_MUTATION);
  const pending = useRef(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  async function mutate(request: CommandRequest) {
    if (pending.current) {
      return { data: null, userErrors: [] };
    }
    pending.current = true;
    setLoading(true);
    setError(null);
    setErrorCode(null);
    try {
      const action = { cancel, resume, fork, recover }[request.kind];
      const response = await action({ variables: { input: request.input } });
      const data = response.data?.workflowControlMutation.command ?? null;
      return { data, userErrors: data?.userErrors ?? [] };
    } catch (cause) {
      if (CombinedGraphQLErrors.is(cause)) {
        setErrorCode(String(cause.errors[0]?.extensions?.code ?? ""));
      }
      setError(cause instanceof Error ? cause : new Error(String(cause)));
      return { data: null, userErrors: [] };
    } finally {
      pending.current = false;
      setLoading(false);
    }
  }
  return {
    mutate,
    loading,
    error,
    errorCode,
    reset: () => {
      setError(null);
      setErrorCode(null);
    },
  };
}
