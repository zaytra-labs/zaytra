"use client";

import { useIntl } from "react-intl";
import { LuSave, LuX } from "react-icons/lu";
import { z } from "zod";
import {
  Button,
  Checkbox,
  Input,
  RecordFields,
  SelectField,
  useConfirm,
  type RecordField,
} from "zaytra/admin";
import { FormStack } from "@/ui-kit/form-stack";
import { RhfField } from "@/ui-kit/rhf-field";
import { useServerForm } from "@/ui-kit/server-form";
import { UtcDateTimeInput } from "../../shared/components/utc-date-time-input";
import { formatDateTime } from "../../shared/format";

const messages = {
  reason: { id: "admin.ops.applyEntitlements.reason", defaultMessage: "Reason" },
  reasonHint: {
    id: "admin.ops.applyEntitlements.reasonHint",
    defaultMessage: "Saved with the change.",
  },
  reasonRequired: {
    id: "admin.ops.applyEntitlements.reasonRequired",
    defaultMessage: "Enter a reason",
  },
  takesEffect: { id: "admin.ops.applyEntitlements.takesEffect", defaultMessage: "Takes effect" },
  immediately: { id: "admin.ops.applyEntitlements.immediately", defaultMessage: "Immediately" },
  later: { id: "admin.ops.applyEntitlements.later", defaultMessage: "On a date" },
  at: { id: "admin.ops.applyEntitlements.at", defaultMessage: "Date and time, UTC" },
  atRequired: { id: "admin.ops.applyEntitlements.atRequired", defaultMessage: "Choose a date" },
  replacePending: {
    id: "admin.ops.applyEntitlements.replacePending",
    defaultMessage: "Replace a pending change",
  },
  discard: { id: "admin.ops.applyEntitlements.discard", defaultMessage: "Discard" },
  submit: { id: "admin.ops.applyEntitlements.submit", defaultMessage: "Apply changes" },
  confirmTitle: {
    id: "admin.ops.applyEntitlements.confirmTitle",
    defaultMessage: "Apply changes to {name}?",
  },
  confirmText: {
    id: "admin.ops.applyEntitlements.confirmText",
    defaultMessage:
      "{count, plural, =0 {No override changes} one {# override changes} other {# overrides change}}. Usage above a lowered value is kept; new work over it is rejected.",
  },
  pending: { id: "admin.ops.applyEntitlements.pending", defaultMessage: "Pending change" },
  kept: { id: "admin.ops.applyEntitlements.kept", defaultMessage: "Kept" },
  replaced: { id: "admin.ops.applyEntitlements.replaced", defaultMessage: "Replaced" },
  profile: { id: "admin.ops.applyEntitlements.profile", defaultMessage: "Profile" },
  apply: { id: "admin.ops.applyEntitlements.apply", defaultMessage: "Apply" },
  applied: { id: "admin.ops.applyEntitlements.applied", defaultMessage: "Change accepted" },
};

const schema = z
  .object({
    reason: z.string().trim().min(1, messages.reasonRequired.id).max(512),
    when: z.enum(["now", "later"]),
    /** ISO instant; read only for `later`. */
    effectiveAt: z.string().nullable(),
    replacePending: z.boolean(),
  })
  .refine((value) => value.when === "now" || value.effectiveAt, {
    path: ["effectiveAt"],
    message: messages.atRequired.id,
  });

type FormValues = z.infer<typeof schema>;

const EMPTY: FormValues = { reason: "", when: "now", effectiveAt: null, replacePending: false };

/** How a prepared change of the limits is applied. */
export interface EntitlementChange {
  reason: string;
  effectiveAt: string | null;
  replacePending: boolean;
}

/** What the confirmation lists. */
export interface EntitlementChangeSummary {
  profile: string;
  overrides: RecordField[];
}

/** Reason and time of the prepared changes; applies them after a confirmation. */
export function EntitlementChangeForm({
  name,
  summary,
  disabled,
  onApply,
  onDone,
}: {
  name: string;
  summary: EntitlementChangeSummary;
  disabled: boolean;
  onApply: (change: EntitlementChange) => Promise<void>;
  /** The changes were applied or discarded. */
  onDone: () => void;
}) {
  const intl = useIntl();
  const confirm = useConfirm();
  const { form, saving, submit } = useServerForm<FormValues>({
    schema,
    defaultValues: EMPTY,
    onSubmit: async ({ reason, when, effectiveAt, replacePending }) => {
      const at = when === "later" ? effectiveAt : null;
      const applied = await confirm({
        title: intl.formatMessage(messages.confirmTitle, { name }),
        content: (
          <div className="flex flex-col gap-4">
            <p className="m-0">
              {intl.formatMessage(messages.confirmText, { count: summary.overrides.length })}
            </p>
            <RecordFields
              items={[
                { label: intl.formatMessage(messages.profile), value: summary.profile },
                {
                  label: intl.formatMessage(messages.takesEffect),
                  value: at ? formatDateTime(at) : intl.formatMessage(messages.immediately),
                },
                ...summary.overrides,
                {
                  label: intl.formatMessage(messages.pending),
                  value: intl.formatMessage(replacePending ? messages.replaced : messages.kept),
                },
              ]}
            />
          </div>
        ),
        okText: intl.formatMessage(messages.apply),
        onConfirm: () => onApply({ reason, effectiveAt: at, replacePending }),
      });
      return { rejected: !applied };
    },
    onSuccess: onDone,
    successMessage: messages.applied.id,
  });
  const when = form.watch("when");
  return (
    <form
      noValidate
      className="max-w-160"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <FormStack>
        <RhfField
          control={form.control}
          name="reason"
          required
          label={intl.formatMessage(messages.reason)}
          help={intl.formatMessage(messages.reasonHint)}
        >
          {({ field, status }) => (
            <Input {...field} maxLength={512} aria-invalid={status === "error" || undefined} />
          )}
        </RhfField>
        <RhfField
          control={form.control}
          name="when"
          label={intl.formatMessage(messages.takesEffect)}
        >
          {({ field }) => (
            <SelectField<FormValues["when"]>
              value={field.value}
              onChange={field.onChange}
              options={[
                { value: "now", label: intl.formatMessage(messages.immediately) },
                { value: "later", label: intl.formatMessage(messages.later) },
              ]}
            />
          )}
        </RhfField>
        {when === "later" && (
          <RhfField
            control={form.control}
            name="effectiveAt"
            required
            label={intl.formatMessage(messages.at)}
          >
            {({ field, status }) => (
              <UtcDateTimeInput
                value={field.value}
                onChange={field.onChange}
                invalid={status === "error"}
              />
            )}
          </RhfField>
        )}
        <RhfField control={form.control} name="replacePending">
          {({ field }) => (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={field.value}
                onCheckedChange={(value) => field.onChange(value === true)}
              />
              {intl.formatMessage(messages.replacePending)}
            </label>
          )}
        </RhfField>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" disabled={saving} onClick={onDone}>
            <LuX aria-hidden />
            {intl.formatMessage(messages.discard)}
          </Button>
          <Button type="submit" disabled={disabled || saving}>
            <LuSave aria-hidden />
            {intl.formatMessage(messages.submit)}
          </Button>
        </div>
      </FormStack>
    </form>
  );
}
