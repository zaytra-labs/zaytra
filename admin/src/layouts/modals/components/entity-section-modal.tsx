"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { DefaultValues, FieldValues, UseFormReturn } from "react-hook-form";
import { useIntl } from "react-intl";
import type { z } from "zod";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";
import {
  useModalForm,
  type IModalFormErrors,
  type ModalFormSuccessMessage,
} from "../hooks/use-modal-form";
import type { IServerUserError } from "../forms/server-errors";
import { ModalFrame, type ModalFrameSize } from "./modal-frame";
import { resolveEntityModalStatus } from "./resolve-entity-modal-status";
import type { SubmitKind } from "./submit-kind";

/** Server `userErrors` code: the entity changed after the editor was opened */
export const REVISION_CONFLICT_CODE = "REVISION_CONFLICT";

export interface IEntitySectionUserError extends IServerUserError {
  code?: string | null;
}

export interface IEntitySectionQuery<TEntity> {
  entity: TEntity | null | undefined;
  loading: boolean;
  error?: { message: string } | null;
  refetch: () => Promise<unknown> | void;
}

export interface IEntitySectionSaveResult {
  /** The mutation returned the entity */
  saved: boolean;
  userErrors: readonly IEntitySectionUserError[];
}

export interface IEntitySectionModalContext<TEntity, TInput extends FieldValues> {
  form: UseFormReturn<TInput>;
  errors: IModalFormErrors;
  entity: TEntity;
}

export interface IEntitySectionSubmitAppearance {
  label: ReactNode;
  danger?: boolean;
}

export interface IEntitySectionModalProps<TEntity, TInput extends FieldValues, TOutput = TInput> {
  title: ReactNode;
  query: IEntitySectionQuery<TEntity>;
  schema: z.ZodType<TOutput, TInput>;
  /** Values before the entity is loaded */
  defaultValues: DefaultValues<TInput>;
  /** Form values from the loaded entity; reapplied after "Load latest data" */
  toFormValues: (entity: TEntity) => TInput;
  /** Saves the section. Returns the mutation result; exceptions are treated as transport errors */
  save: (values: TOutput, entity: TEntity) => Promise<IEntitySectionSaveResult>;
  /** Server error path → form field */
  fieldMap?: Readonly<Record<string, string>>;
  successMessage: ModalFormSuccessMessage<TOutput>;
  /** Called after a successful save, before closing (to refresh the parent) */
  onSaved?: () => unknown;
  submitKind?: SubmitKind;
  size?: ModalFrameSize;
  /** Additional submit-blocking condition; the function receives the loaded entity (for example, the list is truncated) */
  submitDisabled?: boolean | ((entity: TEntity) => boolean);
  /** Submit label and kind from the current form values: a lifecycle operation instead of `submitKind` */
  submitAppearance?: (values: TInput, entity: TEntity) => IEntitySectionSubmitAppearance | null;
  children: (context: IEntitySectionModalContext<TEntity, TInput>) => ReactNode;
}

/**
 * Modal for editing a single entity section (F6): loading, states, a form on
 * `useModalForm`, revision conflict with reloading of the latest data, error banner.
 * Domain wrappers only wire up the query and the mutation.
 */
export function EntitySectionModal<TEntity, TInput extends FieldValues, TOutput = TInput>({
  title,
  query,
  schema,
  defaultValues,
  toFormValues,
  save,
  fieldMap,
  successMessage,
  onSaved,
  submitKind = "save",
  size,
  submitDisabled = false,
  submitAppearance,
  children,
}: IEntitySectionModalProps<TEntity, TInput, TOutput>) {
  const intl = useIntl();
  const { entity, loading, error, refetch } = query;
  const [conflict, setConflict] = useState(false);
  const [reloadError, setReloadError] = useState<string | null>(null);
  // Counter of successful reloads of the latest revision: it triggers replacing the form with its values
  const [reloadTick, setReloadTick] = useState(0);
  const toFormValuesRef = useRef(toFormValues);
  toFormValuesRef.current = toFormValues;
  const entityRef = useRef(entity);
  entityRef.current = entity;

  const modalForm = useModalForm<TInput, TOutput>({
    schema,
    defaultValues,
    values: entity ? toFormValues(entity) : undefined,
    fieldMap,
    successMessage,
    submitKind,
    onSubmit: async (values) => {
      const current = entityRef.current;
      if (!current) {
        return { rejected: true };
      }
      setConflict(false);
      const result = await save(values, current);
      const conflicted = result.userErrors.some((item) => item.code === REVISION_CONFLICT_CODE);
      const userErrors = result.userErrors.filter((item) => item.code !== REVISION_CONFLICT_CODE);
      if (conflicted) {
        setConflict(true);
        return { userErrors, rejected: true };
      }
      if (userErrors.length > 0) {
        return { userErrors };
      }
      if (!result.saved) {
        throw new Error(intl.formatMessage({ id: "admin.core.common.unexpectedError" }));
      }
      try {
        await onSaved?.();
      } catch (error) {
        // The data is already saved: a parent refresh failure must not look like a save failure
        console.error(error);
      }
      return { userErrors };
    },
  });
  const { form, errors } = modalForm;

  const reloadLatest = useCallback(async () => {
    setReloadError(null);
    try {
      await refetch();
    } catch (error) {
      setReloadError(error instanceof Error ? error.message : null);
      return;
    }
    setConflict(false);
    setReloadTick((tick) => tick + 1);
  }, [refetch]);

  // After reloading the latest revision, unsaved input is replaced with its values
  useEffect(() => {
    const latest = entityRef.current;
    if (reloadTick > 0 && latest) {
      form.reset(toFormValuesRef.current(latest));
    }
  }, [reloadTick, form]);

  const status = resolveEntityModalStatus({ entity, loading, error, conflict });
  const appearance = entity && submitAppearance ? submitAppearance(form.watch(), entity) : null;

  return (
    <ModalFrame
      title={title}
      size={size}
      status={status}
      error={entity ? (reloadError ?? error?.message) : undefined}
      onRetry={() => refetch()}
      onReloadLatest={reloadLatest}
      submit={{
        ...modalForm.frameProps.submit,
        label: appearance?.label,
        danger: appearance?.danger,
        disabled:
          !form.formState.isDirty ||
          (typeof submitDisabled === "function"
            ? !entity || submitDisabled(entity)
            : submitDisabled),
      }}
    >
      <FormErrorBanner transport={errors.transport} global={errors.global} />
      {entity ? children({ form, errors, entity }) : null}
    </ModalFrame>
  );
}
