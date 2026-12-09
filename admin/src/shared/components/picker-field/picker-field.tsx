"use client";

import { Avatar, Button, Flex, Input, Tag } from "antd";
import { createStyles } from "antd-style";
import { LuX } from "react-icons/lu";
import { useIntl } from "react-intl";
import { useEntityPicker } from "@/shared/components/entity-picker-modal/hooks/use-entity-picker";
import type {
  IPickableEntity,
  PickerEntityType,
} from "@/shared/components/entity-picker-modal/types";

const useStyles = createStyles(({ token }) => ({
  tags: {
    display: "flex",
    flexWrap: "wrap",
    gap: token.marginXXS,
  },
  tag: {
    margin: 0,
  },
  tagsError: {
    padding: token.paddingXXS,
    border: `1px solid ${token.colorError}`,
    borderRadius: token.borderRadius,
  },
  main: {
    flex: 1,
    minWidth: 0,
  },
}));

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
  /** antd status for highlighting an error from `RhfField` */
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
  const { styles, cx } = useStyles();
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
    <Flex gap={8} align="flex-start" data-testid={testId}>
      <div className={styles.main}>
        {selectionMode === "single" ? (
          <Input
            readOnly
            disabled={disabled}
            id={id}
            status={status}
            aria-label={ariaLabel}
            value={value[0]?.title ?? ""}
            placeholder={placeholder}
            prefix={
              value[0]?.image ? <Avatar size={20} shape="square" src={value[0].image} /> : undefined
            }
            allowClear={clearable && hasValue && !disabled ? { clearIcon: <LuX /> } : false}
            onClear={() => onChange([])}
            onClick={disabled ? undefined : openPicker}
            onKeyDown={(event) => {
              if (!disabled && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault();
                openPicker();
              }
            }}
            data-testid={testId ? `${testId}-input` : undefined}
          />
        ) : (
          <div
            role="group"
            aria-label={ariaLabel}
            className={cx(styles.tags, hasValue && status === "error" && styles.tagsError)}
          >
            {hasValue ? (
              value.map((entity) => (
                <Tag
                  key={entity.id}
                  className={styles.tag}
                  closable={clearable && !disabled}
                  closeIcon={
                    <LuX
                      role="img"
                      aria-label={intl.formatMessage(
                        { id: "admin.core.pickerField.remove" },
                        { title: entity.title },
                      )}
                    />
                  }
                  onClose={(event) => {
                    event.preventDefault();
                    onChange(value.filter((item) => item.id !== entity.id));
                  }}
                >
                  {entity.title}
                </Tag>
              ))
            ) : (
              <Input
                readOnly
                disabled={disabled}
                id={id}
                status={status}
                aria-label={ariaLabel}
                placeholder={placeholder}
                onClick={disabled ? undefined : openPicker}
              />
            )}
          </div>
        )}
      </div>
      <Button
        disabled={disabled}
        onClick={openPicker}
        data-testid={testId ? `${testId}-open` : undefined}
      >
        {buttonLabel}
      </Button>
    </Flex>
  );
}
