/**
 * @e2eScope Ops settings
 * @e2e UI-ontc — Schedule a platform notice for a future date
 * @e2e UI-oinl — Deliver a notice at its time and report a failed one
 */
"use client";

import { LuSend } from "react-icons/lu";
import { useIntl } from "react-intl";
import { Badge, DataTableFrame, Input, Section, TableCell, TableRow, Textarea } from "zaytra/admin";
import { FormStack } from "@/ui-kit/form-stack";
import { RhfField } from "@/ui-kit/rhf-field";
import { useServerForm } from "@/ui-kit/server-form";
import { OpsErrorState } from "../../shared/components/ops-error";
import { OpsTable } from "../../shared/components/ops-table";
import { UtcDateTimeInput } from "../../shared/components/utc-date-time-input";
import { formatMoment } from "../../shared/format";
import { useInstanceNotices, useScheduleNotice } from "../hooks";
import { scheduleNoticeSchema, type ScheduleNoticeFormValues } from "./schedule-notice-schema";
import { SettingsActions, SettingsForm } from "./settings-form";

const messages = {
  title: { id: "admin.ops.scheduleNotice.title", defaultMessage: "Platform notices" },
  description: {
    id: "admin.ops.scheduleNotice.description",
    defaultMessage: "Email to every active, verified platform user at the time you choose.",
  },
  subject: { id: "admin.ops.scheduleNotice.subject", defaultMessage: "Subject" },
  subjectRequired: {
    id: "admin.ops.scheduleNotice.subjectRequired",
    defaultMessage: "Enter a subject",
  },
  subjectInvalid: {
    id: "admin.ops.scheduleNotice.subjectInvalid",
    defaultMessage: "Use one line of at most 160 characters",
  },
  sendAt: { id: "admin.ops.scheduleNotice.sendAt", defaultMessage: "Send at, UTC" },
  dateRequired: { id: "admin.ops.scheduleNotice.dateRequired", defaultMessage: "Choose a date" },
  body: { id: "admin.ops.scheduleNotice.body", defaultMessage: "Text" },
  bodyHint: { id: "admin.ops.scheduleNotice.bodyHint", defaultMessage: "Plain text." },
  textRequired: { id: "admin.ops.scheduleNotice.textRequired", defaultMessage: "Enter the text" },
  textTooLong: {
    id: "admin.ops.scheduleNotice.textTooLong",
    defaultMessage: "Use at most 8192 characters",
  },
  schedule: { id: "admin.ops.scheduleNotice.schedule", defaultMessage: "Schedule notice" },
  scheduled: { id: "admin.ops.scheduleNotice.scheduled", defaultMessage: "Notice scheduled" },
  recipients: { id: "admin.ops.scheduleNotice.recipients", defaultMessage: "Recipients" },
  status: { id: "admin.ops.scheduleNotice.status", defaultMessage: "Status" },
  statusScheduled: { id: "admin.ops.scheduleNotice.statusScheduled", defaultMessage: "Scheduled" },
  statusAccepted: {
    id: "admin.ops.scheduleNotice.statusAccepted",
    defaultMessage: "Accepted {date}",
  },
  statusFailed: { id: "admin.ops.scheduleNotice.statusFailed", defaultMessage: "Failed: {error}" },
  empty: { id: "admin.ops.scheduleNotice.empty", defaultMessage: "No notice was scheduled." },
};

const EMPTY = { subject: "", text: "", sendAt: undefined };

/** Schedules a notice to the platform users and lists the scheduled ones. */
export function NoticesCard() {
  const intl = useIntl();
  const { notices, loading, error, refetch } = useInstanceNotices();
  const { scheduleNotice } = useScheduleNotice();
  const { form, errors, saving, submit, discard } = useServerForm<ScheduleNoticeFormValues>({
    schema: scheduleNoticeSchema,
    defaultValues: EMPTY,
    onSubmit: scheduleNotice,
    onSuccess: () => discard(),
    successMessage: messages.scheduled.id,
  });
  return (
    <Section
      title={intl.formatMessage(messages.title)}
      description={intl.formatMessage(messages.description)}
      loading={loading}
    >
      <div className="flex flex-col gap-4">
        <SettingsForm errors={errors} onSubmit={submit} className="max-w-160">
          <FormStack>
            <div className="grid grid-cols-2 gap-4">
              <RhfField
                control={form.control}
                name="subject"
                required
                label={intl.formatMessage(messages.subject)}
              >
                {({ field, status }) => (
                  <Input
                    {...field}
                    maxLength={160}
                    aria-invalid={status === "error" || undefined}
                  />
                )}
              </RhfField>
              <RhfField
                control={form.control}
                name="sendAt"
                required
                label={intl.formatMessage(messages.sendAt)}
              >
                {({ field, status }) => (
                  <UtcDateTimeInput
                    value={field.value ?? null}
                    onChange={(value) => field.onChange(value ?? undefined)}
                    invalid={status === "error"}
                  />
                )}
              </RhfField>
            </div>
            <RhfField
              control={form.control}
              name="text"
              required
              label={intl.formatMessage(messages.body)}
              help={intl.formatMessage(messages.bodyHint)}
            >
              {({ field, status }) => (
                <Textarea
                  {...field}
                  rows={3}
                  maxLength={8192}
                  aria-invalid={status === "error" || undefined}
                />
              )}
            </RhfField>
          </FormStack>
          <SettingsActions
            label={intl.formatMessage(messages.schedule)}
            icon={<LuSend aria-hidden />}
            saving={saving}
          />
        </SettingsForm>
        {error ? (
          <OpsErrorState error={error} onRetry={() => void refetch()} />
        ) : (
          <DataTableFrame>
            <OpsTable
              columns={[
                {
                  key: "subject",
                  label: intl.formatMessage(messages.subject),
                  className: "w-[34%]",
                },
                { key: "sendAt", label: intl.formatMessage(messages.sendAt) },
                {
                  key: "recipients",
                  label: intl.formatMessage(messages.recipients),
                  align: "right",
                },
                { key: "status", label: intl.formatMessage(messages.status) },
              ]}
              empty={notices.length ? undefined : intl.formatMessage(messages.empty)}
            >
              {notices.map((notice) => (
                <TableRow key={notice.id}>
                  <TableCell className="whitespace-normal">{notice.subject}</TableCell>
                  <TableCell>{formatMoment(notice.sendAt)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {notice.recipients ?? "—"}
                  </TableCell>
                  <TableCell>
                    {notice.error ? (
                      <Badge variant="error">
                        {intl.formatMessage(messages.statusFailed, { error: notice.error })}
                      </Badge>
                    ) : notice.acceptedAt ? (
                      <Badge variant="success">
                        {intl.formatMessage(messages.statusAccepted, {
                          date: formatMoment(notice.acceptedAt),
                        })}
                      </Badge>
                    ) : (
                      <Badge variant="info">{intl.formatMessage(messages.statusScheduled)}</Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </OpsTable>
          </DataTableFrame>
        )}
      </div>
    </Section>
  );
}
