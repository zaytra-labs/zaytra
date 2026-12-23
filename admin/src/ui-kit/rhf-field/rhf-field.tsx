"use client";

import type { ReactNode } from "react";
import {
  Controller,
  type Control,
  type ControllerFieldState,
  type ControllerRenderProps,
  type FieldPath,
  type FieldValues,
} from "react-hook-form";
import { FormField, type FormFieldProps } from "@/ui-kit/form-field";

export interface IRhfFieldProps<
  TFieldValues extends FieldValues,
  TName extends FieldPath<TFieldValues>,
> extends Omit<FormFieldProps, "children" | "error"> {
  name: TName;
  /** May be omitted inside `FormProvider` */
  control?: Control<TFieldValues>;
  /** The control; receives `field` and `fieldState` from the Controller */
  children: (props: {
    field: ControllerRenderProps<TFieldValues, TName>;
    fieldState: ControllerFieldState;
    /** Field status for the control: `error` when the field has an error (`aria-invalid`) */
    status: "error" | undefined;
  }) => ReactNode;
}

/**
 * Form field: Controller + FormField + error message. `admin.*` error keys
 * are translated in FormField. A hand-written error div in modals is not allowed.
 */
export function RhfField<TFieldValues extends FieldValues, TName extends FieldPath<TFieldValues>>({
  name,
  control,
  children,
  ...fieldProps
}: IRhfFieldProps<TFieldValues, TName>) {
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => (
        <FormField {...fieldProps} error={fieldState.error?.message}>
          {children({
            field,
            fieldState,
            status: fieldState.error ? "error" : undefined,
          })}
        </FormField>
      )}
    />
  );
}
