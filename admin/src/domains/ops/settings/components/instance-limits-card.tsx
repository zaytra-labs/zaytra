/**
 * @e2eScope Ops settings
 * @e2e UI-olmi — Save an instance limit and reject an empty value
 */
"use client";

import { useState } from "react";
import { useIntl } from "react-intl";
import { DataTableFrame, Section, TableCell, TableRow, useToast } from "zaytra/admin";
import { OpsErrorState, useOpsErrorText } from "../../shared/components/ops-error";
import { CellText, OpsTable } from "../../shared/components/ops-table";
import { TermModeSelect, TermValueInput, useModeLabel } from "../../shared/components/term-fields";
import { formatTermValue, sameTerm } from "../../shared/format";
import { useOperatorSession } from "../../shared/session/operator-session";
import { termInput, termProblem, type TermDraft } from "../../shared/terms";
import { useInstanceLimits, useSetInstanceLimits } from "../hooks";
import { SettingsActions } from "./settings-form";

const messages = {
  title: { id: "admin.ops.instanceLimits.title", defaultMessage: "Instance limits" },
  text: {
    id: "admin.ops.instanceLimits.text",
    defaultMessage: "Limits that apply to the whole installation, not to one organization.",
  },
  limit: { id: "admin.ops.instanceLimits.limit", defaultMessage: "Limit" },
  mode: { id: "admin.ops.instanceLimits.mode", defaultMessage: "Mode" },
  value: { id: "admin.ops.instanceLimits.value", defaultMessage: "Value" },
  empty: {
    id: "admin.ops.instanceLimits.empty",
    defaultMessage: "No service declares an instance limit.",
  },
  save: { id: "admin.ops.instanceLimits.save", defaultMessage: "Save limits" },
  saved: { id: "admin.ops.instanceLimits.saved", defaultMessage: "Instance limits saved" },
};

/** Limits of the whole installation, saved together. */
export function InstanceLimitsCard() {
  const intl = useIntl();
  const toast = useToast();
  const errorText = useOpsErrorText();
  const modeLabel = useModeLabel();
  const { can } = useOperatorSession();
  const { limits, loading, error, refetch } = useInstanceLimits();
  const { setInstanceLimits } = useSetInstanceLimits();
  const [drafts, setDrafts] = useState<Record<string, TermDraft>>({});
  const [saving, setSaving] = useState(false);
  const writable = can("settings:write");
  const rows = limits.map(({ limit, current }) => ({
    limit,
    current,
    // A limit without a value yet starts in the first mode the catalog allows.
    term:
      drafts[limit.key] ??
      current ??
      (limit.kind === "GATE" ? { enabled: false } : { mode: limit.modes[0] }),
  }));
  const dirty = rows.some(({ limit, current }) => {
    const draft = drafts[limit.key];
    return draft && !sameTerm(current, draft);
  });
  const invalid = rows.some(({ limit, term }) => termProblem(limit, term));

  const save = async () => {
    setSaving(true);
    try {
      await setInstanceLimits(rows.map(({ limit, term }) => termInput(limit, term)));
      setDrafts({});
      toast.success(intl.formatMessage(messages.saved));
    } catch (failure) {
      toast.error(errorText(failure));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section
      title={intl.formatMessage(messages.title)}
      description={intl.formatMessage(messages.text)}
      loading={loading}
    >
      {error ? (
        <OpsErrorState error={error} onRetry={() => void refetch()} />
      ) : (
        <div className="flex flex-col gap-4">
          <DataTableFrame>
            <OpsTable
              columns={[
                { key: "limit", label: intl.formatMessage(messages.limit), className: "w-[50%]" },
                { key: "mode", label: intl.formatMessage(messages.mode), className: "w-[25%]" },
                { key: "value", label: intl.formatMessage(messages.value) },
              ]}
              empty={rows.length ? undefined : intl.formatMessage(messages.empty)}
            >
              {rows.map(({ limit, term }) => {
                const change = (next?: TermDraft) =>
                  next && setDrafts({ ...drafts, [limit.key]: next });
                return (
                  <TableRow key={limit.key}>
                    <TableCell>
                      <CellText mono title={limit.key} sub={limit.countedAs} />
                    </TableCell>
                    <TableCell>
                      {writable ? (
                        <TermModeSelect limit={limit} term={term} onChange={change} />
                      ) : term.mode ? (
                        modeLabel(term.mode)
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell>
                      {writable ? (
                        <TermValueInput limit={limit} term={term} onChange={change} />
                      ) : (
                        formatTermValue({ kind: limit.kind, unit: limit.unit, ...term })
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </OpsTable>
          </DataTableFrame>
          {writable && rows.length > 0 && (
            <SettingsActions
              label={intl.formatMessage(messages.save)}
              saving={saving}
              disabled={!dirty || invalid}
              onSave={() => void save()}
            />
          )}
        </div>
      )}
    </Section>
  );
}
