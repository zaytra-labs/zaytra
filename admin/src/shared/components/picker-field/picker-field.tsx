"use client";

import { LuX } from "react-icons/lu";
import { useIntl } from "react-intl";
import { useEntityPicker } from "@/shared/components/entity-picker-modal/hooks/use-entity-picker";
import type {
  IPickableEntity,
  PickerEntityType,
} from "@/shared/components/entity-picker-modal/types";

import { cn, Badge, Button, Avatar, AvatarImage, Input } from "zaytra/admin";

const styles = {
  tags: "flex flex-wrap gap-1",
  tag: "m-0",
  tagsError: "p-1 border border-destructive rounded-md",
  main: "flex-1 min-w-0",
};

export interface PickerFieldProps<T extends IPickableEntity = IPickableEntity> {
  /** Entity type from the `EntityPickerModal` config registry */
  entityType: PickerEntityType;
  /** Selected entities; for `single`, an array of 0 or 1 elements */
  value: readonly T[];
  onChange: (entities: T[]) => void;
  selectionMode?: "single" | "multi";
  /** Shown while nothing is selected */
  placeholder?: string;
  /**
   * Allow clearing the selection: the "×" button in single, removing tags in multi, and confirming an empty
   * selection in the dialog. Pass `false` for required fields.
   */
  clearable?: boolean;
  excludeIds?: string[];
  maxSelection?: number;
  queryMeta?: unknown;
  disabled?: boolean;
  /** Error highlighting from `RhfField` */
  status?: "error" | "warning";
  ariaLabel?: string;
  /** Input field id for `FieldLabel htmlFor` */
  id?: string;
  testId?: string;
}

/**
 * Entity picker field on top of `EntityPickerModal`: read-only, with a "Select" button and clearing.
 * Replaces hand-written readonly Input + Button combinations.
 */
export function PickerField<T extends IPickableEntity = IPickableEntity>({
  entityType,
  value,
  onChange,
  selectionMode = "single",
  placeholder,
  clearable = true,
  excludeIds,
  maxSelection,
  queryMeta,
  disabled = false,
  status,
  ariaLabel,
  id,
  testId,
}: PickerFieldProps<T>) {
  const intl = useIntl();
  const { openPicker } = useEntityPicker<T>({
    entityType,
    selectionMode,
    initialSelection: value.map((entity) => entity.id),
    excludeIds,
    maxSelection,
    allowEmptySelection: clearable,
    queryMeta,
    onConfirm: (entities) => onChange(entities),
  });

  const hasValue = value.length > 0;
  const buttonLabel = intl.formatMessage({
    id: hasValue ? "admin.core.pickerField.change" : "admin.core.pickerField.select",
  });

  return (
    <div className="flex gap-2 items-start" data-testid={testId}>
      <div className={styles.main}>
        {selectionMode === "single" ? (
          <div className="relative">
            {value[0]?.image ? (
              <Avatar className="pointer-events-none absolute top-1/2 left-2.5 size-5 -translate-y-1/2 rounded-md">
                <AvatarImage src={value[0].image} />
              </Avatar>
            ) : null}
            <Input
              readOnly
              disabled={disabled}
              id={id}
              aria-invalid={status === "error" || undefined}
              aria-label={ariaLabel}
              value={value[0]?.title ?? ""}
              placeholder={placeholder}
              className={cn(
                "cursor-pointer",
                value[0]?.image && "pl-9",
                clearable && hasValue && !disabled && "pr-8",
              )}
              onClick={disabled ? undefined : openPicker}
              onKeyDown={(event) => {
                if (!disabled && (event.key === "Enter" || event.key === " ")) {
                  event.preventDefault();
                  openPicker();
                }
              }}
              data-testid={testId ? `${testId}-input` : undefined}
            />
            {clearable && hasValue && !disabled ? (
              <button
                type="button"
                className="absolute top-1/2 right-2 flex size-5 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
                aria-label={intl.formatMessage(
                  { id: "admin.core.pickerField.remove" },
                  { title: value[0]?.title ?? "" },
                )}
                onClick={() => onChange([])}
              >
                <LuX className="size-3.5" />
              </button>
            ) : null}
          </div>
        ) : (
          <div
            role="group"
            aria-label={ariaLabel}
            className={cn(styles.tags, hasValue && status === "error" && styles.tagsError)}
          >
            {hasValue ? (
              value.map((entity) => (
                <Badge
                  key={entity.id}
                  variant="outline"
                  className={cn(styles.tag, "h-6 font-normal")}
                >
                  {entity.title}
                  {clearable && !disabled ? (
                    <button
                      type="button"
                      className="-mr-1 rounded-sm text-muted-foreground hover:text-foreground"
                      aria-label={intl.formatMessage(
                        { id: "admin.core.pickerField.remove" },
                        { title: entity.title },
                      )}
                      onClick={() => onChange(value.filter((item) => item.id !== entity.id))}
                    >
                      <LuX className="size-3" />
                    </button>
                  ) : null}
                </Badge>
              ))
            ) : (
              <Input
                aria-invalid={status === "error" || undefined}
                readOnly
                disabled={disabled}
                id={id}
                aria-label={ariaLabel}
                placeholder={placeholder}
                onClick={disabled ? undefined : openPicker}
              />
            )}
          </div>
        )}
      </div>
      <Button
        variant="outline"
        type="button"
        disabled={disabled}
        onClick={openPicker}
        data-testid={testId ? `${testId}-open` : undefined}
      >
        {buttonLabel}
      </Button>
    </div>
  );
}
