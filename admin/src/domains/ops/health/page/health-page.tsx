/**
 * @e2eScope Ops workflows
 * @e2e UI-ohlt — Show the runtimes and the executors with their last heartbeat
 * @e2e UI-ohdp — Show the dependencies and warn about a lost executor
 */
"use client";

import { useEffect, useState } from "react";
import { LuRefreshCw, LuTriangleAlert } from "react-icons/lu";
import { useIntl } from "react-intl";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Section,
  SkeletonParagraph,
  TableCell,
  TableRow,
} from "zaytra/admin";
import { DataLayout } from "@/layouts/data";
import { OpsErrorState } from "../../shared/components/ops-error";
import { CellText, OpsTable } from "../../shared/components/ops-table";
import { formatAge } from "../../shared/format";
import { useHealth } from "../hooks";

const messages = {
  title: { id: "admin.ops.health.title", defaultMessage: "Health" },
  description: {
    id: "admin.ops.health.description",
    defaultMessage:
      "Dependencies, runtimes and the executors that serve them, as the platform observes them now.",
  },
  updated: {
    id: "admin.ops.health.updated",
    defaultMessage: "Updated {age} ago",
  },
  refresh: { id: "admin.ops.health.refresh", defaultMessage: "Refresh" },
  staleTitle: {
    id: "admin.ops.health.staleTitle",
    defaultMessage: "{count, plural, one {# executor is stale} other {# executors are stale}}",
  },
  staleText: {
    id: "admin.ops.health.staleText",
    defaultMessage: "{id} has not sent a heartbeat for {age}.",
  },
  staleRecovery: {
    id: "admin.ops.health.staleRecovery",
    defaultMessage: "Work it held is recovered automatically.",
  },
  latency: {
    id: "admin.ops.health.latency",
    defaultMessage: "{ms} ms latency · checked {age} ago",
  },
  ago: { id: "admin.ops.health.ago", defaultMessage: "{age} ago" },
  noDependencies: {
    id: "admin.ops.health.noDependencies",
    defaultMessage: "No dependency has been observed yet.",
  },
  runtimes: { id: "admin.ops.health.runtimes", defaultMessage: "Runtimes" },
  runtimesDescription: {
    id: "admin.ops.health.runtimesDescription",
    defaultMessage: "Where each service runs.",
  },
  runtime: { id: "admin.ops.health.runtime", defaultMessage: "Runtime" },
  application: { id: "admin.ops.health.application", defaultMessage: "application {name}" },
  roles: { id: "admin.ops.health.roles", defaultMessage: "Roles" },
  workerGroups: { id: "admin.ops.health.workerGroups", defaultMessage: "Worker groups" },
  services: { id: "admin.ops.health.services", defaultMessage: "Services" },
  executors: { id: "admin.ops.health.executors", defaultMessage: "Executors" },
  executorsDescription: {
    id: "admin.ops.health.executorsDescription",
    defaultMessage: "Each running process reports a heartbeat.",
  },
  connected: { id: "admin.ops.health.connected", defaultMessage: "{count} connected" },
  partlyStale: { id: "admin.ops.health.partlyStale", defaultMessage: "{stale} of {count} stale" },
  none: { id: "admin.ops.health.none", defaultMessage: "None" },
  executor: { id: "admin.ops.health.executor", defaultMessage: "Executor" },
  version: { id: "admin.ops.health.version", defaultMessage: "Version" },
  state: { id: "admin.ops.health.state", defaultMessage: "State" },
  heartbeat: { id: "admin.ops.health.heartbeat", defaultMessage: "Last heartbeat" },
  stale: { id: "admin.ops.health.stale", defaultMessage: "Stale" },
  noRuntimes: { id: "admin.ops.health.noRuntimes", defaultMessage: "No runtime is registered." },
  noExecutors: {
    id: "admin.ops.health.noExecutors",
    defaultMessage: "No executor has reported a heartbeat.",
  },
};

/** The current time, refreshed every second, for the ages on the page. */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** States arrive in upper case. */
const sentenceCase = (state: string) =>
  state.charAt(0).toUpperCase() + state.slice(1).toLowerCase();

/** Dependency states of workflow control: `HEALTHY`, `UNAVAILABLE` or `DISABLED` (not configured). */
function dependencyVariant(state: string) {
  switch (state.toUpperCase()) {
    case "HEALTHY":
      return "success" as const;
    case "DISABLED":
      return "muted" as const;
    default:
      return "error" as const;
  }
}

/** An executor serves work only while `CONNECTED` and fresh; `RETIRED` is an orderly stop. */
function executorVariant(item: { state: string; stale: boolean }) {
  const state = item.state.toUpperCase();
  if (state === "CONNECTED") {
    return item.stale ? ("error" as const) : ("success" as const);
  }
  return state === "RETIRED" ? ("muted" as const) : ("error" as const);
}

const serving = (item: { state: string; stale: boolean }) => executorVariant(item) === "success";

export default function HealthPage() {
  const intl = useIntl();
  const health = useHealth();
  const [checkedAt, setCheckedAt] = useState(() => Date.now());
  const now = useNow();
  const refresh = () => {
    // The age counts from the answer, not from the click; a failed read shows its error state.
    health.refetch().then(
      () => setCheckedAt(Date.now()),
      () => undefined,
    );
  };
  const live = health.executors.filter((item) => item.state.toUpperCase() !== "RETIRED");
  const stale = live.filter((item) => !serving(item));
  return (
    <DataLayout
      name="ops-health"
      title={intl.formatMessage(messages.title)}
      description={intl.formatMessage(messages.description)}
      fullWidth
      extra={
        <>
          <span className="text-sm text-muted-foreground">
            {intl.formatMessage(messages.updated, { age: formatAge(checkedAt, now) })}
          </span>
          <Button type="button" variant="outline" onClick={refresh} loading={health.refreshing}>
            {health.refreshing ? null : <LuRefreshCw aria-hidden />}
            {intl.formatMessage(messages.refresh)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        {health.error && <OpsErrorState error={health.error} onRetry={refresh} />}
        {stale.length > 0 && (
          <Alert variant="destructive">
            <LuTriangleAlert aria-hidden />
            <AlertTitle>
              {intl.formatMessage(messages.staleTitle, { count: stale.length })}
            </AlertTitle>
            <AlertDescription>
              <p className="m-0">
                {stale
                  .map((item) =>
                    intl.formatMessage(messages.staleText, {
                      id: item.id,
                      age: formatAge(item.lastHeartbeatAt, now),
                    }),
                  )
                  .join(" ")}{" "}
                {intl.formatMessage(messages.staleRecovery)}
              </p>
            </AlertDescription>
          </Alert>
        )}
        {health.loading.dependencies ? (
          <SkeletonParagraph rows={3} />
        ) : health.dependencies.length === 0 ? (
          <p className="m-0 text-sm text-muted-foreground">
            {intl.formatMessage(messages.noDependencies)}
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {health.dependencies.map((item) => (
              <div
                key={item.dependency}
                className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="truncate text-base font-medium">{item.dependency}</span>
                  <Badge variant={dependencyVariant(item.state)}>{sentenceCase(item.state)}</Badge>
                </div>
                <span className="text-sm text-muted-foreground">
                  {intl.formatMessage(messages.latency, {
                    ms: item.latencyMs,
                    age: formatAge(item.observedAt, now),
                  })}
                </span>
              </div>
            ))}
          </div>
        )}
        <Section
          variant="plain"
          title={intl.formatMessage(messages.runtimes)}
          description={intl.formatMessage(messages.runtimesDescription)}
          loading={health.loading.runtimes}
          flush
        >
          <OpsTable
            empty={health.runtimes.length ? undefined : intl.formatMessage(messages.noRuntimes)}
            columns={[
              { key: "runtime", label: intl.formatMessage(messages.runtime) },
              { key: "roles", label: intl.formatMessage(messages.roles) },
              { key: "groups", label: intl.formatMessage(messages.workerGroups) },
              {
                key: "services",
                label: intl.formatMessage(messages.services),
                className: "w-[34%]",
              },
              { key: "executors", label: intl.formatMessage(messages.executors) },
            ]}
          >
            {health.runtimes.map((runtime) => {
              const own = live.filter((item) => item.runtime === runtime.name);
              const ownStale = own.filter((item) => !serving(item)).length;
              return (
                <TableRow key={runtime.name}>
                  <TableCell>
                    <CellText
                      mono
                      title={runtime.name}
                      sub={
                        runtime.application
                          ? intl.formatMessage(messages.application, { name: runtime.application })
                          : undefined
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <CellText mono title={runtime.roles.join(", ")} />
                  </TableCell>
                  <TableCell>
                    <CellText mono title={runtime.workerGroups.join(", ") || "—"} />
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <div className="flex flex-wrap gap-1">
                      {runtime.services.map((service) => (
                        <Badge key={service} variant="outline">
                          {service}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell>
                    {!own.length ? (
                      <span className="text-muted-foreground">
                        {intl.formatMessage(messages.none)}
                      </span>
                    ) : ownStale ? (
                      <Badge variant="error">
                        {intl.formatMessage(messages.partlyStale, {
                          stale: ownStale,
                          count: own.length,
                        })}
                      </Badge>
                    ) : (
                      intl.formatMessage(messages.connected, { count: own.length })
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </OpsTable>
        </Section>
        <Section
          variant="plain"
          title={intl.formatMessage(messages.executors)}
          description={intl.formatMessage(messages.executorsDescription)}
          loading={health.loading.executors}
          flush
        >
          <OpsTable
            empty={health.executors.length ? undefined : intl.formatMessage(messages.noExecutors)}
            columns={[
              { key: "executor", label: intl.formatMessage(messages.executor) },
              { key: "runtime", label: intl.formatMessage(messages.runtime) },
              { key: "version", label: intl.formatMessage(messages.version) },
              { key: "state", label: intl.formatMessage(messages.state) },
              { key: "heartbeat", label: intl.formatMessage(messages.heartbeat) },
            ]}
          >
            {health.executors.map((item) => (
              <TableRow key={item.id}>
                <TableCell>
                  <CellText mono title={item.id} />
                </TableCell>
                <TableCell>
                  <CellText mono title={item.runtime} />
                </TableCell>
                <TableCell>{item.version}</TableCell>
                <TableCell>
                  <Badge variant={executorVariant(item)}>
                    {item.stale && item.state.toUpperCase() === "CONNECTED"
                      ? intl.formatMessage(messages.stale)
                      : sentenceCase(item.state)}
                  </Badge>
                </TableCell>
                <TableCell>
                  {intl.formatMessage(messages.ago, { age: formatAge(item.lastHeartbeatAt, now) })}
                </TableCell>
              </TableRow>
            ))}
          </OpsTable>
        </Section>
      </div>
    </DataLayout>
  );
}
