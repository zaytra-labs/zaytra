"use client";

import { useEffect, useRef, type ReactNode } from "react";
import {
  get,
  useFieldArray,
  useFormState,
  type ArrayPath,
  type Control,
  type FieldArray,
  type FieldArrayWithId,
  type FieldValues,
  type Path,
  type UseFieldArrayProps,
} from "react-hook-form";
import { LuArrowDown, LuArrowUp, LuPlus, LuTrash2 } from "react-icons/lu";
import { useIntl } from "react-intl";
import { useConfirm, type ConfirmOptions, Button, Text, EmptyState } from "zaytra/admin";

const styles = {
  rows: "flex flex-col gap-3",
  row: "flex items-start gap-2",
  rowBody: "flex-1 min-w-0",
  add: "self-start",
  rowActions: "flex items-center flex-none gap-0.5",
};

export interface ListEditorRowContext<
  TFieldValues extends FieldValues,
  TName extends ArrayPath<TFieldValues>,
> {
  field: FieldArrayWithId<TFieldValues, TName, "id">;
  index: number;
  /** Item path for `RhfField`: `${name}.${index}` */
  path: `${TName}.${number}`;
}

export interface ListEditorProps<
  TFieldValues extends FieldValues,
  TName extends ArrayPath<TFieldValues>,
> {
  // The third `Control` parameter (resolver result type) does not matter for the array and differs between forms.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: Control<TFieldValues, any, any>;
  name: TName;
  /** Array length and validation rules (`minLength`, `maxLength`, `validate`); the error is shown below the list */
  rules?: UseFieldArrayProps<TFieldValues, TName>["rules"];
  /** Renders the row body; the editor adds the remove and move buttons */
  renderRow: (context: ListEditorRowContext<TFieldValues, TName>) => ReactNode;
  /** Value of a new row */
  createItem: () => FieldArray<TFieldValues, TName>;
  addLabel?: ReactNode;
  /** Add button size; defaults to `small` */
  addSize?: "sm" | "default";
  /** `header` puts the add button above the rows (for long lists), `footer` below them */
  addPlacement?: "header" | "footer";
  /** Shows up and down arrows */
  reorder?: boolean;
  /** Prevents removing the last `minItems` rows */
  minItems?: number;
  /** When the limit is reached, the add button stays but is disabled, with a hint about the limit */
  maxItems?: number;
  /** Show text about the reached limit below the list; yes by default */
  showLimitHint?: boolean;
  /**
   * Removal confirmation: `true` means the standard text, an object means a custom title and content.
   * Without it the row is removed immediately (acceptable only for empty and draft rows).
   */
  confirmRemove?: boolean | Pick<ConfirmOptions, "title" | "content">;
  /** Content when there are no rows; no placeholder by default */
  emptyTitle?: ReactNode;
  disabled?: boolean;
  testId?: string;
}

/** Editor of a dynamic list of rows on `useFieldArray`: adding, removing, ordering, confirmation. */
export function ListEditor<
  TFieldValues extends FieldValues,
  TName extends ArrayPath<TFieldValues>,
>({
  control,
  name,
  rules,
  renderRow,
  createItem,
  addLabel,
  addSize = "sm",
  addPlacement = "footer",
  reorder = false,
  minItems = 0,
  maxItems,
  showLimitHint = true,
  confirmRemove,
  emptyTitle,
  disabled = false,
  testId,
}: ListEditorProps<TFieldValues, TName>) {
  const intl = useIntl();
  const confirm = useConfirm();
  const { fields, append, remove, move } = useFieldArray({ control, name, rules });
  const { errors } = useFormState({ control, name: name as Path<TFieldValues> });
  const rowsRef = useRef<HTMLDivElement>(null);
  // Current rows for callbacks that run after `await` and see a stale closure.
  const fieldsRef = useRef(fields);
  fieldsRef.current = fields;
  const frameRef = useRef<number | undefined>(undefined);
  useEffect(
    () => () => {
      if (frameRef.current !== undefined) {
        cancelAnimationFrame(frameRef.current);
      }
    },
    [],
  );

  const arrayError = get(errors, name) as
    { message?: string; root?: { message?: string } } | undefined;
  const arrayErrorMessage = arrayError?.root?.message ?? arrayError?.message;

  const limitReached = maxItems !== undefined && fields.length >= maxItems;
  const canRemove = !disabled && fields.length > minItems;

  const moveRow = (index: number, target: number) => {
    const rowId = fields[index]?.id;
    move(index, target);
    // The button at the list edge is disabled, so focus returns to the one that remains available.
    frameRef.current = requestAnimationFrame(() => {
      const row = rowsRef.current?.querySelector<HTMLElement>(`[data-row-id="${rowId}"]`);
      const preferred = row?.querySelector<HTMLButtonElement>(
        `[data-action="${target < index ? "up" : "down"}"]:not(:disabled)`,
      );
      const fallback = row?.querySelector<HTMLButtonElement>(
        `[data-action="${target < index ? "down" : "up"}"]:not(:disabled)`,
      );
      (preferred ?? fallback)?.focus();
    });
  };

  const handleRemove = async (rowId: string) => {
    if (confirmRemove) {
      const custom = typeof confirmRemove === "object" ? confirmRemove : undefined;
      const confirmed = await confirm({
        kind: "destructive",
        title: custom?.title ?? intl.formatMessage({ id: "admin.core.listEditor.removeTitle" }),
        content: custom?.content,
      });
      if (!confirmed) {
        return;
      }
    }
    // The list may have changed while the dialog was open: the index and the `minItems` limit are checked again.
    const current = fieldsRef.current;
    const index = current.findIndex((field) => field.id === rowId);
    if (index >= 0 && current.length > minItems) {
      remove(index);
    }
  };

  const handleAdd = () => append(createItem());

  const addButton = disabled ? null : (
    <Button
      variant="outline"
      size={addSize}
      type="button"
      className={styles.add}
      disabled={limitReached}
      onClick={handleAdd}
      data-testid={testId ? `${testId}-add` : undefined}
    >
      <LuPlus />
      {addLabel ?? intl.formatMessage({ id: "admin.core.listEditor.add" })}
    </Button>
  );

  return (
    <div className="flex flex-col gap-3" data-testid={testId}>
      {addPlacement === "header" ? addButton : null}
      {fields.length === 0 && emptyTitle ? (
        <EmptyState
          title={emptyTitle}
          onClick={!disabled && !limitReached ? handleAdd : undefined}
        />
      ) : null}
      <div className={styles.rows} ref={rowsRef}>
        {fields.map((field, index) => (
          <div
            key={field.id}
            className={styles.row}
            data-row-id={field.id}
            data-testid={testId ? `${testId}-row-${index}` : undefined}
          >
            <div className={styles.rowBody}>
              {renderRow({ field, index, path: `${name}.${index}` as `${TName}.${number}` })}
            </div>
            <div className={styles.rowActions}>
              {reorder ? (
                <>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    type="button"
                    disabled={disabled || index === 0}
                    data-action="up"
                    aria-label={intl.formatMessage(
                      { id: "admin.core.listEditor.moveUp" },
                      { index: index + 1 },
                    )}
                    onClick={() => moveRow(index, index - 1)}
                  >
                    <LuArrowUp />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    type="button"
                    disabled={disabled || index === fields.length - 1}
                    data-action="down"
                    aria-label={intl.formatMessage(
                      { id: "admin.core.listEditor.moveDown" },
                      { index: index + 1 },
                    )}
                    onClick={() => moveRow(index, index + 1)}
                  >
                    <LuArrowDown />
                  </Button>
                </>
              ) : null}
              <Button
                variant="ghost-destructive"
                size="icon-sm"
                type="button"
                disabled={!canRemove}
                aria-label={intl.formatMessage(
                  { id: "admin.core.listEditor.remove" },
                  { index: index + 1 },
                )}
                data-testid={testId ? `${testId}-remove-${index}` : undefined}
                onClick={() => void handleRemove(field.id)}
              >
                <LuTrash2 />
              </Button>
            </div>
          </div>
        ))}
      </div>
      {limitReached && showLimitHint && !disabled ? (
        <Text tone="secondary">
          {intl.formatMessage({ id: "admin.core.listEditor.maxReached" }, { count: maxItems })}
        </Text>
      ) : null}
      {arrayErrorMessage ? (
        <Text tone="danger" role="alert">
          {arrayErrorMessage}
        </Text>
      ) : null}
      {addPlacement === "footer" ? addButton : null}
    </div>
  );
}
