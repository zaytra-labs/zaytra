"use client";

import { useMutation } from "@apollo/client/react";
import { organizationOutcome, refreshRoleViews } from "./organization-outcome";
import { useCallback } from "react";
import { CREATE_ROLE_MUTATION } from "../graphql";
import type {
  ApiRoleCreateInput,
  ApiOrganizationUpdatePayload,
  ApiRole,
  ApiRolePermissionInput,
  ApiGenericUserError,
} from "@/graphql/types";

interface CreateRoleResult {
  role: ApiRole | null;
  userErrors: ApiGenericUserError[];
}

interface CreateRoleInput {
  organizationId: string;
  domain: string;
  name: string;
  displayName: string;
  description?: string;
  permissions: ApiRolePermissionInput[];
}

interface UseCreateRoleReturn {
  createRole: (input: CreateRoleInput) => Promise<CreateRoleResult>;
  loading: boolean;
  error: Error | null;
}

/**
 * Hook for creating a new custom role.
 * Requires admin permission.
 * Domain can be "org" for organization-level or "project:{uuid}" for project-specific.
 */
export function useCreateRole(): UseCreateRoleReturn {
  const [mutate, { loading, error }] = useMutation<
    { organizationUpdate: ApiOrganizationUpdatePayload },
    { organizationId: string; input: ApiRoleCreateInput }
  >(CREATE_ROLE_MUTATION);

  const createRole = useCallback(
    async (input: CreateRoleInput): Promise<CreateRoleResult> => {
      const { organizationId, ...values } = input;
      const result = await mutate({
        ...refreshRoleViews,
        variables: { organizationId, input: values },
      });
      const payload = result.data?.organizationUpdate;
      const { success, userErrors } = organizationOutcome(payload);
      const position = payload?.operationResults.find((op) => op.position === 0);
      return {
        role: success ? (position?.role ?? null) : null,
        userErrors,
      };
    },
    [mutate],
  );

  return {
    createRole,
    loading,
    error: error ?? null,
  };
}
