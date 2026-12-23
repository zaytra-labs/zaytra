"use client";
import { useIntl } from "react-intl";
import type { ApiAppCapabilityReadiness } from "@/graphql/types";
import { Badge } from "zaytra/admin";

const STATUS_MESSAGE_IDS: Record<string, string> = {
  READY: "admin.apps.management.readiness.status.ready",
  NOT_CONFIGURED: "admin.apps.management.readiness.status.notConfigured",
  CHECKING: "admin.apps.management.readiness.status.checking",
  INVALID: "admin.apps.management.readiness.status.invalid",
  UNAVAILABLE: "admin.apps.management.readiness.status.unavailable",
};

const CAPABILITY_MESSAGE_IDS: Record<string, string> = {
  notifications: "admin.apps.management.readiness.capability.notifications",
  greeting: "admin.apps.management.readiness.capability.greeting",
};

export function AppReadinessTag({ readiness }: { readiness: ApiAppCapabilityReadiness }) {
  const intl = useIntl();
  const capabilityId = readiness.capability ? CAPABILITY_MESSAGE_IDS[readiness.capability] : null;
  const capabilityLabel = readiness.capability
    ? capabilityId
      ? intl.formatMessage({ id: capabilityId })
      : readiness.capability
    : intl.formatMessage({ id: "admin.apps.management.readiness.capability.app" });

  return (
    <Badge variant={readiness.status === "READY" ? "success" : "warning"}>
      {capabilityLabel}:{" "}
      {STATUS_MESSAGE_IDS[readiness.status]
        ? intl.formatMessage({ id: STATUS_MESSAGE_IDS[readiness.status] })
        : readiness.status}
    </Badge>
  );
}
