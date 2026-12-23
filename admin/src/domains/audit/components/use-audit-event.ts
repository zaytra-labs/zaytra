"use client";

import { useIntl } from "react-intl";
import { AuditAction, AuditActorType } from "@/graphql/types";
import type { AuditTimelineEntry } from "../graphql";

const actionConfig = {
  [AuditAction.Create]: "admin.system.auditEventCard.created",
  [AuditAction.Update]: "admin.system.auditEventCard.updated",
  [AuditAction.Delete]: "admin.system.auditEventCard.deleted",
} as const;

const entityConfig: Record<string, string> = {
  Project: "admin.system.auditEventCard.project",
};

/** Words of a technical name: `app.installation` and `AppInstallation` become "app installation". */
export function humanize(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[._/-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** The moment an event is shown at: when it was applied or, without that, when it happened. */
export function auditEventTime(
  entry: Pick<AuditTimelineEntry, "applications" | "occurredAt">,
): string {
  return entry.applications[0]?.appliedAt ?? entry.occurredAt;
}

/** Name of the user or the service that caused an event. */
export function useAuditActor() {
  const intl = useIntl();

  return (entry: {
    actor: AuditTimelineEntry["actor"];
    source: Pick<AuditTimelineEntry["source"], "service">;
  }): string => {
    if (entry.actor.type === AuditActorType.User) {
      const name = [entry.actor.user?.firstName, entry.actor.user?.lastName]
        .filter(Boolean)
        .join(" ")
        .trim();
      return name || intl.formatMessage({ id: "admin.system.auditEventCard.administrator" });
    }
    if (entry.actor.type === AuditActorType.Service) {
      return intl.formatMessage(
        { id: "admin.system.auditEventCard.service" },
        { service: humanize(entry.source.service) },
      );
    }
    return intl.formatMessage({ id: "admin.system.auditEventCard.system" });
  };
}

/** Texts of an audit event in the locale of the page. */
export function useAuditEvent() {
  const intl = useIntl();
  const actor = useAuditActor();

  return (entry: AuditTimelineEntry) => {
    const action = intl.formatMessage({ id: actionConfig[entry.action] });
    const entityId = entityConfig[entry.aggregate.type];
    const entity = entityId ? intl.formatMessage({ id: entityId }) : humanize(entry.aggregate.type);
    return {
      action,
      entity,
      actor: actor(entry),
      summary: intl.formatMessage(
        { id: "admin.system.auditEventCard.value0Value1" },
        { value0: action, value1: entity },
      ),
      timestamp: new Date(auditEventTime(entry)),
    };
  };
}
