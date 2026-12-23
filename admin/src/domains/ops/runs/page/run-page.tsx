"use client";

import { useState } from "react";
import { LuEye, LuInfo } from "react-icons/lu";
import { useIntl } from "react-intl";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  EmptyState,
  RecordFields,
  Section,
  Text,
} from "zaytra/admin";
import { DataLayout } from "@/layouts/data";
import { useBreadcrumbs } from "@/layouts/shell";
import type { ModulePageProps } from "@/registry";
import { useDisclosePayloadModal, type OpsDisclosure } from "../../modals";
import { OpsErrorState } from "../../shared/components/ops-error";
import { formatDateTime } from "../../shared/format";
import { routeParam } from "../../shared/route-param";
import { useOperatorSession } from "../../shared/session/operator-session";
import { useRuns } from "../hooks";
import { runStatusLabel, runStatusVariant, shortRunId } from "../lib";

const messages = {
  notFound: {
    id: "admin.ops.run.notFound",
    defaultMessage: "This run is not retained.",
  },
  run: { id: "admin.ops.run.run", defaultMessage: "Run {id} · application {application}" },
  queue: { id: "admin.ops.run.queue", defaultMessage: "queue {queue}" },
  disclose: { id: "admin.ops.run.disclose", defaultMessage: "Disclose payload" },
  status: { id: "admin.ops.run.status", defaultMessage: "Status" },
  attempts: { id: "admin.ops.run.attempts", defaultMessage: "Attempts" },
  started: { id: "admin.ops.run.started", defaultMessage: "Started" },
  updated: { id: "admin.ops.run.updated", defaultMessage: "Updated" },
  observeTitle: {
    id: "admin.ops.run.observeTitle",
    defaultMessage: "Runs cannot be resumed or cancelled here",
  },
  observeText: {
    id: "admin.ops.run.observeText",
    defaultMessage:
      "Recovery after an executor stops is automatic. Operators only observe retained runs.",
  },
  payload: { id: "admin.ops.run.payload", defaultMessage: "Payload" },
  hidden: {
    id: "admin.ops.run.hidden",
    defaultMessage: "The payload is not disclosed.",
  },
  gone: { id: "admin.ops.run.gone", defaultMessage: "The payload is no longer retained." },
  input: { id: "admin.ops.run.input", defaultMessage: "input: {value}" },
  output: { id: "admin.ops.run.output", defaultMessage: "output: {value}" },
  nothing: { id: "admin.ops.run.nothing", defaultMessage: "nothing" },
  failed: {
    id: "admin.ops.run.failed",
    defaultMessage: "The run failed. The output holds the redacted error.",
  },
  disclosed: {
    id: "admin.ops.run.disclosed",
    defaultMessage: "Disclosed {date}. Reason: “{reason}”. Sensitive fields stay redacted.",
  },
};

/** One retained run. Its payload is read only for an audit reason and leaves with the page. */
export default function RunPage({ pathParams }: ModulePageProps) {
  const runId = routeParam(pathParams.runId);
  return <Run key={runId} runId={runId} />;
}

function Run({ runId }: { runId: string }) {
  const intl = useIntl();
  const { can } = useOperatorSession();
  const { runs, error, initialLoading, refetch } = useRuns({ id: runId });
  const { push: openDisclose } = useDisclosePayloadModal();
  const [disclosure, setDisclosure] = useState<OpsDisclosure>();
  useBreadcrumbs([{ label: shortRunId(runId) }]);
  const run = runs.find((item) => item.id === runId);

  if (!run) {
    return (
      <DataLayout name="ops-run" loading={initialLoading}>
        {error ? (
          <OpsErrorState error={error} onRetry={() => void refetch()} />
        ) : (
          <EmptyState heading title={intl.formatMessage(messages.notFound)} />
        )}
      </DataLayout>
    );
  }

  return (
    <DataLayout
      name="ops-run"
      title={<span className="font-mono text-base">{run.operation}</span>}
      description={
        <>
          {intl.formatMessage(messages.run, {
            id: (
              <Text key="id" code title={runId}>
                {shortRunId(runId)}
              </Text>
            ),
            application: run.application,
          })}
          {run.queue && " · " + intl.formatMessage(messages.queue, { queue: run.queue })}
        </>
      }
      extra={
        can("workflows:disclose") && (
          <Button
            type="button"
            variant="outline"
            onClick={() => openDisclose({ runId, onDisclosed: setDisclosure })}
          >
            <LuEye aria-hidden />
            {intl.formatMessage(messages.disclose)}
          </Button>
        )
      }
    >
      <div className="flex max-w-220 flex-col gap-6">
        <RecordFields
          items={[
            {
              label: intl.formatMessage(messages.status),
              value: (
                <Badge variant={runStatusVariant(run.status)}>{runStatusLabel(run.status)}</Badge>
              ),
            },
            { label: intl.formatMessage(messages.attempts), value: run.attempts },
            {
              label: intl.formatMessage(messages.started),
              value: formatDateTime(run.startedAt, { seconds: true }),
            },
            {
              label: intl.formatMessage(messages.updated),
              value: formatDateTime(run.updatedAt, { seconds: true }),
            },
          ]}
        />
        <Alert role="note">
          <LuInfo aria-hidden />
          <AlertTitle>{intl.formatMessage(messages.observeTitle)}</AlertTitle>
          <AlertDescription>{intl.formatMessage(messages.observeText)}</AlertDescription>
        </Alert>
        <Section variant="plain" title={intl.formatMessage(messages.payload)}>
          <Payload disclosure={disclosure} />
        </Section>
      </div>
    </DataLayout>
  );
}

function Payload({ disclosure }: { disclosure?: OpsDisclosure }) {
  const intl = useIntl();
  if (!disclosure?.payload) {
    return (
      <p className="m-0 text-sm text-muted-foreground">
        {intl.formatMessage(disclosure ? messages.gone : messages.hidden)}
      </p>
    );
  }
  const { input, output, failed } = disclosure.payload;
  const nothing = intl.formatMessage(messages.nothing);
  return (
    <div className="flex flex-col gap-2">
      {failed && (
        <p className="m-0 text-sm text-destructive">{intl.formatMessage(messages.failed)}</p>
      )}
      <pre className="m-0 max-h-120 overflow-auto rounded-md bg-muted p-3 font-mono text-xs leading-5 whitespace-pre-wrap">
        {intl.formatMessage(messages.input, { value: input ?? nothing })}
        {"\n"}
        {intl.formatMessage(messages.output, { value: output ?? nothing })}
      </pre>
      <p className="m-0 text-xs text-muted-foreground">
        {intl.formatMessage(messages.disclosed, {
          date: formatDateTime(disclosure.at),
          reason: disclosure.reason,
        })}
      </p>
    </div>
  );
}
