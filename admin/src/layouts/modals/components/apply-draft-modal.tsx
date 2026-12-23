"use client";

import type { ReactNode } from "react";
import type { FieldValues, UseFormReturn } from "react-hook-form";
import type { z } from "zod";
import type { IModalStackPayload } from "../types";
import { useModalStackContext } from "../hooks/use-modal-context";
import { useModalForm } from "../hooks/use-modal-form";
import { ModalFrame, type ModalFrameSize } from "./modal-frame";
import type { FormSuccessMessage } from "@/ui-kit/server-form";

/** Draft modal payload: the edited item and the apply callback */
export interface IApplyDraftPayload<TItem> extends IModalStackPayload {
  item: TItem;
  /** Title; if not passed, `title` is taken from props */
  title?: ReactNode;
  /** Called after successful validation; the call is synchronous and the server is not involved */
  onApply: (item: TItem) => void;
}

export interface IApplyDraftModalProps<TItem, TValues extends FieldValues = TItem & FieldValues> {
  // Without `toFormValues` the form values match the item; consumers set both generics explicitly.
  /** Modal name for the testid; defaults to `type` from the registry */
  name?: string;
  /** Title, if the payload does not set one */
  title?: ReactNode;
  size?: ModalFrameSize;
  schema: z.ZodType<TValues, TValues>;
  /** Form values from the item; by default the item is used as the values */
  toFormValues?: (item: TItem) => TValues;
  /** Builds the applied item from the form values; by default the form values are returned */
  toItem?: (values: TValues, item: TItem) => TItem;
  /** Optional success toast; without it the modal closes silently */
  successMessage?: FormSuccessMessage<TValues>;
  /** Form body */
  children: (context: { form: UseFormReturn<TValues>; item: TItem }) => ReactNode;
}

/**
 * Modal for editing an item draft without the server (S19): payload `{ item, onApply }`,
 * `ModalFrame` with an "Apply" button, a form on `useModalForm`. The item is returned to the parent
 * via `onApply`, and the parent saves the collection itself (CollectionManager, list editor).
 */
export function ApplyDraftModal<TItem, TValues extends FieldValues = TItem & FieldValues>({
  name,
  title,
  size,
  schema,
  toFormValues,
  toItem,
  successMessage,
  children,
}: IApplyDraftModalProps<TItem, TValues>) {
  const { payload } = useModalStackContext();
  const draft = payload as unknown as IApplyDraftPayload<TItem>;
  const initial = toFormValues ? toFormValues(draft.item) : (draft.item as unknown as TValues);

  const modalForm = useModalForm<TValues, TValues>({
    schema,
    defaultValues: initial as never,
    submitKind: "apply",
    successMessage,
    onSubmit: (values) => {
      draft.onApply(toItem ? toItem(values, draft.item) : (values as unknown as TItem));
    },
  });

  return (
    <ModalFrame
      name={name}
      title={draft.title ?? title}
      size={size}
      submit={modalForm.frameProps.submit}
    >
      {children({ form: modalForm.form, item: draft.item })}
    </ModalFrame>
  );
}
