"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  useForm,
  type DefaultValues,
  type FieldValues,
  type Path,
  type UseFormProps,
  type UseFormReturn,
} from "react-hook-form";
import { useIntl } from "react-intl";
import type { z } from "zod";
import { useToast } from "zaytra/admin";
import { mapServerErrors, type IServerUserError } from "../forms/server-errors";
import type { SubmitKind } from "../components/submit-kind";
import { useModalStackContext } from "./use-modal-context";

/** What `onSubmit` returns on server business errors */
export interface IModalFormResult {
  userErrors?: readonly IServerUserError[] | null;
  /**
   * The save was rejected without messages (for example, a revision conflict shown by the frame):
   * the form stays open, dirty state and values are kept, the success toast is not shown.
   */
  rejected?: boolean;
}

/** intl key of the success toast, with ICU parameters if needed */
export type ModalFormSuccessMessage<TOutput> =
  string | { id: string; values?: (values: TOutput) => Record<string, string | number> };

export interface IUseModalFormOptions<TInput extends FieldValues, TOutput> {
  schema: z.ZodType<TOutput, TInput>;
  defaultValues: DefaultValues<TInput>;
  /**
   * Values coming from outside (entity loading). When they change the form is resynchronized,
   * but the user's unsaved input is kept (`keepDirtyValues`).
   */
  values?: TInput;
  /**
   * Saves. Returns the server's `userErrors` (they go to the fields and the banner) or nothing.
   * Transport errors (throw) go to the banner and the toast.
   */
  onSubmit: (values: TOutput) => Promise<IModalFormResult | void> | IModalFormResult | void;
  /** Server error path → form field, if the server field name differs from the form */
  fieldMap?: Readonly<Record<string, string>>;
  /** Success toast */
  successMessage?: ModalFormSuccessMessage<TOutput>;
  /**
   * Track the stack's dirty flag. Disabled for confirmation forms (typing "DELETE"),
   * where closing without an "unsaved changes" prompt is expected.
   */
  trackDirty?: boolean;
  /** Close the modal via `forcePop` after success (yes by default) */
  closeOnSuccess?: boolean;
  /** Called after a successful save, before closing */
  onSuccess?: (values: TOutput) => void;
  /** Submit button label kind */
  submitKind?: SubmitKind;
  /** When to validate (onSubmit by default); onChange for forms with live validation */
  mode?: UseFormProps["mode"];
}

export interface IModalFormErrors {
  /** `userErrors` messages not bound to a field */
  global: string[];
  /** Transport error text (network, 5xx, exception) */
  transport: string | null;
}

export interface IUseModalFormReturn<TInput extends FieldValues> {
  form: UseFormReturn<TInput>;
  errors: IModalFormErrors;
  saving: boolean;
  /** Run validation and save */
  submit: () => Promise<void>;
  /** Spread into `ModalFrame`: `<ModalFrame {...modalForm.frameProps} />`; saving and dirty are taken from the stack */
  frameProps: {
    submit: { kind: SubmitKind; onClick: () => void };
  };
}

/**
 * Modal form: RHF + zod, automatic stack dirty flag, close blocking while saving,
 * reset after save, `userErrors` into `setError`, closing via `forcePop`.
 * The only place where a modal synchronizes the dirty flag manually.
 */
export function useModalForm<TInput extends FieldValues, TOutput = TInput>({
  schema,
  defaultValues,
  onSubmit,
  fieldMap,
  successMessage,
  closeOnSuccess = true,
  onSuccess,
  submitKind = "save",
  values: externalValues,
  trackDirty = true,
  mode,
}: IUseModalFormOptions<TInput, TOutput>): IUseModalFormReturn<TInput> {
  const intl = useIntl();
  const toast = useToast();
  const { setDirty, setSaving, forcePop } = useModalStackContext();
  const typedForm = useForm<TInput, unknown, TOutput>({
    resolver: zodResolver(schema),
    mode,
    defaultValues,
    values: externalValues,
    resetOptions: { keepDirtyValues: true },
  });
  // The only cast: consumers work with `UseFormReturn<TInput>`, while submit values are typed as TOutput
  const form = typedForm as unknown as UseFormReturn<TInput>;

  const [saving, setSavingState] = useState(false);
  const [errors, setErrors] = useState<IModalFormErrors>({ global: [], transport: null });
  const submittingRef = useRef(false);
  const onSubmitRef = useRef(onSubmit);
  onSubmitRef.current = onSubmit;
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;
  const defaultValuesRef = useRef(defaultValues);
  defaultValuesRef.current = defaultValues;
  // fieldMap and successMessage are usually literals in the component body: kept in a ref so submit is stable
  const fieldMapRef = useRef(fieldMap);
  fieldMapRef.current = fieldMap;
  const successMessageRef = useRef(successMessage);
  successMessageRef.current = successMessage;

  const isDirty = form.formState.isDirty && trackDirty;
  useEffect(() => {
    setDirty(isDirty);
  }, [isDirty, setDirty]);

  useEffect(() => {
    setSaving(saving);
    return () => setSaving(false);
  }, [saving, setSaving]);

  const submit = useCallback(async () => {
    if (submittingRef.current) {
      return;
    }

    await typedForm.handleSubmit(async (values) => {
      submittingRef.current = true;
      // Block stack closing synchronously without waiting for the effect
      setSaving(true);
      setSavingState(true);
      setErrors({ global: [], transport: null });

      try {
        const result = await onSubmitRef.current(values);
        const userErrors = result?.userErrors ?? [];

        if (result?.rejected && userErrors.length === 0) {
          return;
        }

        if (userErrors.length > 0) {
          const mapped = mapServerErrors(userErrors, {
            fieldMap: fieldMapRef.current,
            knownFields: Object.keys({ ...defaultValuesRef.current, ...form.getValues() }),
          });
          for (const { field, message } of mapped.fieldErrors) {
            form.setError(field as Path<TInput>, { type: "server", message });
          }
          setErrors({ global: mapped.formErrors, transport: null });
          const [firstField] = mapped.fieldErrors;
          if (firstField) {
            // Controls without a ref (Select, cards) are not focused: the error is already shown in the field
            try {
              form.setFocus(firstField.field as Path<TInput>);
            } catch {
              // no element to focus
            }
          }
          return;
        }

        form.reset(form.getValues());
        setDirty(false);
        onSuccessRef.current?.(values);
        const message = successMessageRef.current;
        if (message) {
          toast.success(
            typeof message === "string"
              ? message
              : intl.formatMessage({ id: message.id }, message.values?.(values)),
          );
        }
        if (closeOnSuccess) {
          forcePop();
        }
      } catch (error) {
        const text =
          error instanceof Error && error.message
            ? error.message
            : intl.formatMessage({ id: "admin.core.common.unexpectedError" });
        setErrors({ global: [], transport: text });
      } finally {
        submittingRef.current = false;
        setSaving(false);
        setSavingState(false);
      }
    })();
  }, [closeOnSuccess, form, forcePop, intl, setDirty, setSaving, toast, typedForm]);

  return {
    form,
    errors,
    saving,
    submit,
    frameProps: {
      submit: { kind: submitKind, onClick: () => void submit() },
    },
  };
}
