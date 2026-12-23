"use client";

import { useMemo, type ReactNode } from "react";
import { useIntl } from "react-intl";
import { z } from "zod";
import { ModalFrame, useModalForm, type ModalFrameSize, type SubmitKind } from "@/layouts/modals";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";
import { FormRow, SelectField, Textarea } from "zaytra/admin";
import { RhfField } from "@/ui-kit/rhf-field";
import type { FormSuccessMessage, IServerFormResult } from "@/ui-kit/server-form";

/** Preset reason: `value` is a stable code, `label` is already translated text */
export interface IReasonPreset {
  value: string;
  label: string;
}

/** What `onSubmit` receives: the selected reason, the comment, and a ready string for the API */
export interface IReasonDialogResult {
  preset: string | null;
  comment: string;
  /** Reason label and comment separated by a colon; `null` if both are empty */
  reason: string | null;
}

interface IReasonDialogFormValues {
  preset: string | null;
  comment: string;
}

export interface IReasonDialogProps {
  title: ReactNode;
  /** Explanation above the fields: what exactly is being confirmed (status transition, action) */
  description?: ReactNode;
  /** Comment field label */
  label?: ReactNode;
  /** Placeholder inside the field; depends on `required` by default */
  placeholder?: string;
  /** A reason is required: a selected reason or a non-empty comment is needed */
  required?: boolean;
  /** Preset reasons; without them only the comment is rendered */
  presets?: readonly IReasonPreset[];
  presetLabel?: ReactNode;
  /** Comment length limit */
  maxLength?: number;
  rows?: number;
  /** Submit label; defaults to `confirm` */
  submitKind?: SubmitKind;
  /** Dangerous action (cancellation, archiving): red button */
  danger?: boolean;
  submitDisabled?: boolean;
  successMessage?: FormSuccessMessage<IReasonDialogResult>;
  size?: ModalFrameSize;
  /** Business errors are returned as `userErrors`; an exception is shown as a transport error */
  onSubmit: (
    result: IReasonDialogResult,
  ) => Promise<IServerFormResult | void> | IServerFormResult | void;
  /** testid prefix of the fields: `<testId>-preset`, `<testId>-comment` */
  testId?: string;
}

/** Builds the reason string from the preset label and the comment */
function composeReason(presetLabel: string | undefined, comment: string): string | null {
  const text = comment.trim();
  if (presetLabel && text) {
    return `${presetLabel}: ${text}`;
  }
  return presetLabel || text || null;
}

/**
 * A "reason or comment" modal on `ModalFrame` and `useModalForm`: an optional choice of a
 * preset reason and a free comment with a limit. Used for confirming
 * status changes where the server accepts a reason or a note.
 */
export function ReasonDialog({
  title,
  description,
  label,
  placeholder,
  required = false,
  presets,
  presetLabel,
  maxLength = 500,
  rows = 4,
  submitKind = "confirm",
  danger = false,
  submitDisabled = false,
  successMessage,
  size = "sm",
  onSubmit,
  testId,
}: IReasonDialogProps) {
  const intl = useIntl();
  const hasPresets = (presets?.length ?? 0) > 0;

  const schema = useMemo(
    () =>
      z
        .object({
          preset: z.string().nullable(),
          comment: z.string().max(maxLength, "admin.core.reasonDialog.tooLong"),
        })
        .superRefine((values, context) => {
          if (required && !values.preset && !values.comment.trim()) {
            context.addIssue({
              code: "custom",
              path: [hasPresets ? "preset" : "comment"],
              message: "admin.core.reasonDialog.required",
            });
          }
        }),
    [hasPresets, maxLength, required],
  );

  const { form, errors, frameProps } = useModalForm<IReasonDialogFormValues>({
    schema,
    defaultValues: { preset: null, comment: "" },
    submitKind,
    successMessage: successMessage as FormSuccessMessage<IReasonDialogFormValues> | undefined,
    onSubmit: ({ preset, comment }) =>
      onSubmit({
        preset,
        comment: comment.trim(),
        reason: composeReason(presets?.find((item) => item.value === preset)?.label, comment),
      }),
  });

  return (
    <ModalFrame
      title={title}
      size={size}
      submit={{ ...frameProps.submit, danger, disabled: submitDisabled }}
    >
      <FormErrorBanner transport={errors.transport} global={errors.global} />
      {description}
      <FormRow columns={1}>
        {hasPresets ? (
          <RhfField
            control={form.control}
            name="preset"
            label={presetLabel ?? intl.formatMessage({ id: "admin.core.reasonDialog.presetLabel" })}
            required={required}
          >
            {({ field, status }) => (
              <SelectField
                invalid={status === "error"}
                name={field.name}
                ref={field.ref}
                value={field.value ?? undefined}
                onBlur={field.onBlur}
                disabled={field.disabled}
                allowClear
                options={(presets ?? []).map(({ value, label: optionLabel }) => ({
                  value,
                  label: optionLabel,
                }))}
                placeholder={intl.formatMessage({
                  id: "admin.core.reasonDialog.presetPlaceholder",
                })}
                onChange={(value) => field.onChange(value ?? null)}
                data-testid={testId ? `${testId}-preset` : undefined}
              />
            )}
          </RhfField>
        ) : null}
        <RhfField
          control={form.control}
          name="comment"
          label={label}
          required={required && !hasPresets}
        >
          {({ field, status }) => (
            <Textarea
              aria-invalid={status === "error" || undefined}
              {...field}
              rows={rows}
              maxLength={maxLength}
              placeholder={
                placeholder ??
                intl.formatMessage({
                  id:
                    required && !hasPresets
                      ? "admin.core.reasonDialog.commentRequired"
                      : "admin.core.reasonDialog.commentOptional",
                })
              }
              data-testid={testId ? `${testId}-comment` : undefined}
            />
          )}
        </RhfField>
      </FormRow>
    </ModalFrame>
  );
}
