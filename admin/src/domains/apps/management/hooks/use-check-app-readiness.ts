"use client";
import { useMutation } from "@apollo/client/react";
import { useProjectAuthorization } from "@/domains/workspace/hooks";
import type { ApiAppInstallationCheckReadinessPayload } from "@/graphql/types";
import { useToast } from "zaytra/admin";
import { APP_CHECK_READINESS_MUTATION } from "../graphql/mutations";

export function useCheckAppReadiness() {
  const toast = useToast();
  const permission = useProjectAuthorization("project.apps", "write");
  const [mutate, { loading }] = useMutation<{
    appsMutation: { appInstallationCheckReadiness: ApiAppInstallationCheckReadinessPayload };
  }>(APP_CHECK_READINESS_MUTATION);
  const check = async (appInstallationId: string, capability: string | null = null) => {
    if (!permission.allowed) {
      return;
    }
    try {
      const response = await mutate({ variables: { appInstallationId, capability } });
      const payload = response.data?.appsMutation.appInstallationCheckReadiness;
      if (!payload) {
        toast.warning("admin.apps.management.readiness.checkFailed");
        return;
      }
      if (toast.userErrors(payload.userErrors, "admin.apps.management.readiness.checkFailed")) {
        return;
      }
      if (payload.readiness?.status === "UNAVAILABLE") {
        toast.warning("admin.apps.management.readiness.checkUnavailable");
      }
    } catch {
      toast.warning("admin.apps.management.readiness.checkFailedRetry");
    }
  };
  return { check, loading, allowed: permission.allowed };
}
