"use client";

import { useEffect } from "react";
import type { FieldValues } from "react-hook-form";
import {
  useServerForm,
  type IUseServerFormOptions,
  type IUseServerFormReturn,
} from "@/ui-kit/server-form";
import type { SubmitKind } from "../components/submit-kind";
import { useModalStackContext } from "./use-modal-context";

export interface IUseModalFormOptions<TInput extends FieldValues, TOutput> extends Omit<
  IUseServerFormOptions<TInput, TOutput>,
  "onSaved" | "onSavingChange"
> {
  /**
   * Track the stack's dirty flag. Disabled for confirmation forms (typing "DELETE"),
   * where closing without an "unsaved changes" prompt is expected.
   */
  trackDirty?: boolean;
  /** Close the modal via `forcePop` after success (yes by default) */
  closeOnSuccess?: boolean;
  /** Submit button label kind */
  submitKind?: SubmitKind;
}

export interface IUseModalFormReturn<
  TInput extends FieldValues,
> extends IUseServerFormReturn<TInput> {
  /** Spread into `ModalFrame`: `<ModalFrame {...modalForm.frameProps} />`; saving and dirty are taken from the stack */
  frameProps: {
    submit: { kind: SubmitKind; onClick: () => void };
  };
}

/**
 * Modal form: `useServerForm` with an automatic stack dirty flag, close blocking while saving and
 * closing via `forcePop`. The only place where a modal synchronizes the dirty flag manually.
 */
export function useModalForm<TInput extends FieldValues, TOutput = TInput>({
  closeOnSuccess = true,
  submitKind = "save",
  trackDirty = true,
  onSuccess,
  ...options
}: IUseModalFormOptions<TInput, TOutput>): IUseModalFormReturn<TInput> {
  const { setDirty, setSaving, forcePop } = useModalStackContext();
  const serverForm = useServerForm<TInput, TOutput>({
    ...options,
    // Synchronous, without waiting for an effect: the stack must not close during a save.
    onSavingChange: setSaving,
    onSaved: () => setDirty(false),
    onSuccess: (values) => {
      onSuccess?.(values);
      if (closeOnSuccess) {
        forcePop();
      }
    },
  });
  const { form, submit } = serverForm;

  const isDirty = form.formState.isDirty && trackDirty;
  useEffect(() => {
    setDirty(isDirty);
  }, [isDirty, setDirty]);

  useEffect(() => () => setSaving(false), [setSaving]);

  return {
    ...serverForm,
    frameProps: {
      submit: { kind: submitKind, onClick: () => void submit() },
    },
  };
}
