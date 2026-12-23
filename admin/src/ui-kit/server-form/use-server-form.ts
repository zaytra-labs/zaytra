"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useCallback, useRef, useState } from "react";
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
import { mapServerErrors, type IServerUserError } from "./server-errors";

/** Outcomes that need non-default form handling after submission. */
export interface IServerFormResult {
  userErrors?: readonly IServerUserError[] | null;
  /** A successful save requires a new page context. Skip the toast and `onSuccess`. */
  redirectTo?: string;
  /**
   * The save was rejected without messages (for example, a revision conflict shown by the frame):
   * the form stays open, dirty state and values are kept, the success toast is not shown.
   */
  rejected?: boolean;
}

/** intl key of the success toast, with ICU parameters if needed */
export type FormSuccessMessage<TOutput> =
  string | { id: string; values?: (values: TOutput) => Record<string, string | number> };

export interface IUseServerFormOptions<TInput extends FieldValues, TOutput> {
  schema: z.ZodType<TOutput, TInput>;
  defaultValues: DefaultValues<TInput>;
  /**
   * Values coming from outside (entity loading). When they change the form is resynchronized,
   * but the user's unsaved input is kept (`keepDirtyValues`).
   */
  values?: TInput;
  /**
   * Saves. Returns the server's `userErrors` (they go to the fields and the banner) or nothing.
   * Transport errors (throw) go to the banner.
   */
  onSubmit: (values: TOutput) => Promise<IServerFormResult | void> | IServerFormResult | void;
  /** Server error path → form field, if the server field name differs from the form */
  fieldMap?: Readonly<Record<string, string>>;
  /** Success toast */
  successMessage?: FormSuccessMessage<TOutput>;
  /** The values were saved and the form is clean again; runs before a redirect and the toast */
  onSaved?: () => void;
  /** Called after a successful save without a redirect */
  onSuccess?: (values: TOutput) => void;
  /** Reports the start and the end of a save synchronously */
  onSavingChange?: (saving: boolean) => void;
  /** When to validate (onSubmit by default); onChange for forms with live validation */
  mode?: UseFormProps["mode"];
}

export interface IServerFormErrors {
  /** `userErrors` messages not bound to a field */
  global: string[];
  /** Transport error text (network, 5xx, exception) */
  transport: string | null;
}

export interface IUseServerFormReturn<TInput extends FieldValues> {
  form: UseFormReturn<TInput>;
  errors: IServerFormErrors;
  saving: boolean;
  /** Run validation and save */
  submit: () => Promise<void>;
  /** Drop the user's input and return to `values`, or to `defaultValues` without them */
  discard: () => void;
}

const NO_ERRORS: IServerFormErrors = { global: [], transport: null };

/**
 * A form that saves to the server: RHF + zod, one save at a time, `userErrors` into `setError`,
 * a clean form after the save. `useModalForm` adds the modal stack to it; a form on a page uses it
 * directly.
 */
export function useServerForm<TInput extends FieldValues, TOutput = TInput>({
  schema,
  values: externalValues,
  mode,
  ...options
}: IUseServerFormOptions<TInput, TOutput>): IUseServerFormReturn<TInput> {
  const intl = useIntl();
  const toast = useToast();
  const typedForm = useForm<TInput, unknown, TOutput>({
    resolver: zodResolver(schema),
    mode,
    defaultValues: options.defaultValues,
    values: externalValues,
    resetOptions: { keepDirtyValues: true },
  });
  // The only cast: consumers work with `UseFormReturn<TInput>`, while submit values are typed as TOutput
  const form = typedForm as unknown as UseFormReturn<TInput>;

  const [saving, setSavingState] = useState(false);
  const [errors, setErrors] = useState<IServerFormErrors>(NO_ERRORS);
  const submittingRef = useRef(false);
  // Options are usually literals in the component body: kept in a ref so `submit` is stable
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const submit = useCallback(async () => {
    if (submittingRef.current) {
      return;
    }

    await typedForm.handleSubmit(async (values) => {
      const setSaving = (next: boolean) => {
        submittingRef.current = next;
        optionsRef.current.onSavingChange?.(next);
        setSavingState(next);
      };
      setSaving(true);
      setErrors(NO_ERRORS);

      try {
        const result = await optionsRef.current.onSubmit(values);
        const { defaultValues, fieldMap, successMessage, onSaved, onSuccess } = optionsRef.current;
        const userErrors = result?.userErrors ?? [];

        if (result?.rejected && userErrors.length === 0) {
          return;
        }

        if (userErrors.length > 0) {
          const mapped = mapServerErrors(userErrors, {
            fieldMap,
            knownFields: Object.keys({ ...defaultValues, ...form.getValues() }),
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

        // `resetOptions` apply to every reset: without this the saved fields would stay dirty and
        // ignore the values that come after the save
        form.reset(form.getValues(), { keepDirtyValues: false });
        onSaved?.();
        if (result?.redirectTo) {
          window.location.replace(result.redirectTo);
          return;
        }
        onSuccess?.(values);
        if (successMessage) {
          toast.success(
            typeof successMessage === "string"
              ? successMessage
              : intl.formatMessage({ id: successMessage.id }, successMessage.values?.(values)),
          );
        }
      } catch (error) {
        const text =
          error instanceof Error && error.message
            ? error.message
            : intl.formatMessage({ id: "admin.core.common.unexpectedError" });
        setErrors({ global: [], transport: text });
      } finally {
        setSaving(false);
      }
    })();
  }, [form, intl, toast, typedForm]);

  const discard = () => {
    form.reset(externalValues ?? options.defaultValues, { keepDirtyValues: false });
    setErrors(NO_ERRORS);
  };

  return { form, errors, saving, submit, discard };
}
