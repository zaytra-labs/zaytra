/**
 * @e2eScope Ops workflows
 * @e2e SC-wi11
 * @e2e UI-orun — Filter the workflow runs and open one of them
 * @e2e UI-orfl — Find a run by ID and status and refuse an ID of another kind
 */
"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { LuCircleMinus } from "react-icons/lu";
import { useIntl } from "react-intl";
import {
  Badge,
  Button,
  DataTableFrame,
  Input,
  SelectField,
  TableCell,
  TableRow,
} from "zaytra/admin";
import { DataLayout } from "@/layouts/data";
import { LoadMore } from "@/ui-kit/cursor-pagination";
import { FormField } from "@/ui-kit/form-field";
import { OpsErrorState } from "../../shared/components/ops-error";
import { useSettled } from "../../shared/components/ops-search";
import { CellText, OpsTable } from "../../shared/components/ops-table";
import { formatMoment } from "../../shared/format";
import { useRuns, type RunFilters } from "../hooks";
import { RUN_STATUSES, runPath, runStatusLabel, runStatusVariant, shortRunId } from "../lib";

const ANY = "ANY";

const messages = {
  title: { id: "admin.ops.runs.title", defaultMessage: "Workflow runs" },
  description: {
    id: "admin.ops.runs.description",
    defaultMessage:
      "Retained durable runs across services and Apps. Filter by run ID, operation or status.",
  },
  filters: { id: "admin.ops.runs.filters", defaultMessage: "Filters" },
  runId: { id: "admin.ops.runs.runId", defaultMessage: "Run ID" },
  operation: { id: "admin.ops.runs.operation", defaultMessage: "Operation" },
  operationPlaceholder: {
    id: "admin.ops.runs.operationPlaceholder",
    defaultMessage: "For example media.importUrl",
  },
  status: { id: "admin.ops.runs.status", defaultMessage: "Status" },
  any: { id: "admin.ops.runs.any", defaultMessage: "Any status" },
  clear: { id: "admin.ops.runs.clear", defaultMessage: "Clear filters" },
  application: { id: "admin.ops.runs.application", defaultMessage: "Application" },
  queue: { id: "admin.ops.runs.queue", defaultMessage: "Queue" },
  attempts: { id: "admin.ops.runs.attempts", defaultMessage: "Attempts" },
  started: { id: "admin.ops.runs.started", defaultMessage: "Started, UTC" },
  updated: { id: "admin.ops.runs.updated", defaultMessage: "Updated" },
  empty: { id: "admin.ops.runs.empty", defaultMessage: "No retained run matches." },
  loaded: {
    id: "admin.ops.runs.loaded",
    defaultMessage: "{count, plural, one {# run loaded} other {# runs loaded}}",
  },
  loadMore: { id: "admin.ops.runs.loadMore", defaultMessage: "Load more" },
};

const NO_FILTERS = { id: "", operation: "", status: ANY };

export default function RunsPage() {
  const intl = useIntl();
  const [draft, setDraft] = useState(NO_FILTERS);
  const settled = useSettled(draft);
  const filters = useMemo<RunFilters>(
    () => ({
      ...(settled.id.trim() ? { id: settled.id.trim() } : {}),
      ...(settled.operation.trim() ? { operation: settled.operation.trim() } : {}),
      ...(settled.status === ANY ? {} : { status: settled.status }),
    }),
    [settled],
  );
  const runs = useRuns(filters);
  return (
    <DataLayout
      name="ops-runs"
      title={intl.formatMessage(messages.title)}
      description={intl.formatMessage(messages.description)}
      loading={runs.initialLoading && settled === NO_FILTERS}
      fullWidth
      toolbar={
        <div
          role="search"
          aria-label={intl.formatMessage(messages.filters)}
          className="flex flex-wrap items-end gap-3"
        >
          <FormField className="w-60" label={intl.formatMessage(messages.runId)}>
            <Input
              className="font-mono"
              value={draft.id}
              onChange={(event) => setDraft({ ...draft, id: event.target.value })}
            />
          </FormField>
          <FormField className="w-60" label={intl.formatMessage(messages.operation)}>
            <Input
              placeholder={intl.formatMessage(messages.operationPlaceholder)}
              value={draft.operation}
              onChange={(event) => setDraft({ ...draft, operation: event.target.value })}
            />
          </FormField>
          <FormField className="w-52" label={intl.formatMessage(messages.status)}>
            <SelectField
              value={draft.status}
              onChange={(status) => setDraft({ ...draft, status })}
              options={[
                { value: ANY, label: intl.formatMessage(messages.any) },
                ...RUN_STATUSES.map((item) => ({
                  value: item as string,
                  label: runStatusLabel(item),
                })),
              ]}
            />
          </FormField>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={intl.formatMessage(messages.clear)}
            onClick={() => setDraft(NO_FILTERS)}
          >
            <LuCircleMinus aria-hidden />
          </Button>
        </div>
      }
    >
      {runs.error ? (
        <OpsErrorState error={runs.error} onRetry={() => void runs.refetch()} />
      ) : (
        <DataTableFrame>
          <OpsTable
            columns={[
              { key: "id", label: intl.formatMessage(messages.runId) },
              { key: "operation", label: intl.formatMessage(messages.operation) },
              { key: "application", label: intl.formatMessage(messages.application) },
              { key: "queue", label: intl.formatMessage(messages.queue) },
              { key: "attempts", label: intl.formatMessage(messages.attempts), align: "right" },
              { key: "status", label: intl.formatMessage(messages.status) },
              { key: "started", label: intl.formatMessage(messages.started) },
              { key: "updated", label: intl.formatMessage(messages.updated) },
            ]}
            empty={
              runs.runs.length || runs.loading ? undefined : intl.formatMessage(messages.empty)
            }
          >
            {runs.runs.map((run) => (
              <TableRow key={run.id}>
                <TableCell>
                  <CellText
                    mono
                    title={
                      <Link className="hover:underline" href={runPath(run.id)} title={run.id}>
                        {shortRunId(run.id)}
                      </Link>
                    }
                  />
                </TableCell>
                <TableCell>
                  <CellText mono title={run.operation} />
                </TableCell>
                <TableCell>{run.application}</TableCell>
                <TableCell>
                  <CellText mono title={run.queue ?? "—"} />
                </TableCell>
                <TableCell className="text-right tabular-nums">{run.attempts}</TableCell>
                <TableCell>
                  <Badge variant={runStatusVariant(run.status)}>{runStatusLabel(run.status)}</Badge>
                </TableCell>
                <TableCell>{formatMoment(run.startedAt)}</TableCell>
                <TableCell>{formatMoment(run.updatedAt)}</TableCell>
              </TableRow>
            ))}
          </OpsTable>
        </DataTableFrame>
      )}
      {runs.error ? null : (
        <LoadMore
          summary={intl.formatMessage(messages.loaded, { count: runs.runs.length })}
          label={intl.formatMessage(messages.loadMore)}
          hasMore={!!runs.nextCursor}
          loading={runs.loadingMore}
          onLoadMore={() => void runs.loadMore()}
        />
      )}
    </DataLayout>
  );
}
