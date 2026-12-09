"use client";

import type { ReactNode } from "react";
import { Button, Dropdown, Flex } from "antd";
import type { MenuProps } from "antd";
import { createStyles } from "antd-style";
import { LuEllipsis, LuPlus } from "react-icons/lu";
import { useIntl } from "react-intl";
import { useConfirm, type ConfirmOptions } from "zaytra/admin";
import { EmptyState } from "zaytra/admin";

const useStyles = createStyles(({ token }) => ({
  row: {
    paddingBlock: token.paddingSM,
    borderBottom: `1px solid ${token.colorBorderSecondary}`,
    "&:last-child": { borderBottom: 0 },
  },
  rowBody: { flex: 1, minWidth: 0 },
  add: { marginTop: token.marginSM },
  footer: { marginTop: token.marginSM },
}));

/** Additional row action (for example, "Make primary") */
export interface ICollectionManagerAction {
  /** Item key; part of the testid `${testId}-${index}-${key}-menu-item` */
  key: string;
  label: ReactNode;
  onClick: () => void;
}

/** Add menu item: an entity type or a creation method */
export interface ICollectionManagerAddItem {
  key: string;
  label: ReactNode;
  onClick: () => void;
}

export interface ICollectionManagerProps<TItem> {
  items: readonly TItem[];
  /** Row key; defaults to `item.key` */
  getKey?: (item: TItem, index: number) => string;
  /** Row body: title, tags, secondary text. The manager adds the actions menu */
  renderRow: (item: TItem, index: number) => ReactNode;
  /** Row name for the `aria-label` of the actions menu button */
  getItemLabel: (item: TItem, index: number) => string;
  /** Open row editing; without a handler there is no menu item */
  onEdit?: (item: TItem, index: number) => void;
  /** Remove the row from the collection */
  onRemove: (item: TItem, index: number) => void;
  /** Additional items between "Edit" and "Delete" (make-default and the like) */
  extraActions?: (item: TItem, index: number) => readonly ICollectionManagerAction[];
  /**
   * Removal confirmation: `true` means the standard text, an object means a custom title and content.
   * Without it the row is removed immediately (acceptable for draft rows that are discarded by closing the modal).
   */
  confirmRemove?: boolean | Pick<ConfirmOptions, "title" | "content">;
  /** Adding with a single action; for several kinds use `addItems` */
  onAdd?: () => void;
  /** Add dropdown menu; if passed, replaces `onAdd` */
  addItems?: readonly ICollectionManagerAddItem[];
  addLabel?: ReactNode;
  editLabel?: ReactNode;
  removeLabel?: ReactNode;
  /** Empty state title; without it an empty list shows nothing */
  emptyTitle?: ReactNode;
  /** Below the list: a note that the list is truncated, hints */
  footer?: ReactNode;
  disabled?: boolean;
  /** testid prefix: `${testId}-${index}-edit-menu-item`, `${testId}-add` */
  testId?: string;
}

/**
 * List of entity rows in a modal (addresses, phone numbers, social media links) with a row actions
 * menu and adding. The consumer owns the collection state: the manager only renders rows and
 * reports intents (edit, remove, extra actions, add).
 */
export function CollectionManager<TItem>({
  items,
  getKey,
  renderRow,
  getItemLabel,
  onEdit,
  onRemove,
  extraActions,
  confirmRemove,
  onAdd,
  addItems,
  addLabel,
  editLabel,
  removeLabel,
  emptyTitle,
  footer,
  disabled = false,
  testId,
}: ICollectionManagerProps<TItem>) {
  const intl = useIntl();
  const { styles } = useStyles();
  const confirm = useConfirm();

  const resolveKey = (item: TItem, index: number) =>
    getKey ? getKey(item, index) : String((item as { key?: string }).key ?? index);
  const itemTestId = (index: number, action: string) =>
    testId ? `${testId}-${index}-${action}-menu-item` : undefined;

  const handleRemove = async (item: TItem, index: number) => {
    if (confirmRemove) {
      const custom = typeof confirmRemove === "object" ? confirmRemove : undefined;
      const confirmed = await confirm({
        kind: "destructive",
        title:
          custom?.title ?? intl.formatMessage({ id: "admin.core.collectionManager.removeTitle" }),
        content: custom?.content,
      });
      if (!confirmed) {
        return;
      }
    }
    onRemove(item, index);
  };

  const menuItems = (item: TItem, index: number): MenuProps["items"] => {
    const extras = extraActions?.(item, index) ?? [];
    return [
      ...(onEdit
        ? [
            {
              key: "edit",
              label: editLabel ?? intl.formatMessage({ id: "admin.core.collectionManager.edit" }),
              "data-testid": itemTestId(index, "edit"),
              onClick: () => onEdit(item, index),
            },
          ]
        : []),
      ...extras.map((action) => ({
        key: action.key,
        label: action.label,
        "data-testid": itemTestId(index, action.key),
        onClick: action.onClick,
      })),
      ...(onEdit || extras.length > 0 ? [{ type: "divider" as const }] : []),
      {
        key: "remove",
        label: removeLabel ?? intl.formatMessage({ id: "admin.core.collectionManager.remove" }),
        danger: true,
        "data-testid": itemTestId(index, "remove"),
        onClick: () => void handleRemove(item, index),
      },
    ];
  };

  const addLabelNode = addLabel ?? intl.formatMessage({ id: "admin.core.collectionManager.add" });
  const addButton = disabled ? null : addItems ? (
    <Dropdown
      menu={{
        items: addItems.map((entry) => ({
          key: entry.key,
          label: entry.label,
          "data-testid": testId ? `${testId}-add-${entry.key}` : undefined,
          onClick: entry.onClick,
        })),
      }}
      trigger={["click"]}
    >
      <Button
        type="dashed"
        icon={<LuPlus />}
        className={styles.add}
        data-testid={testId ? `${testId}-add` : undefined}
      >
        {addLabelNode}
      </Button>
    </Dropdown>
  ) : onAdd ? (
    <Button
      type="dashed"
      icon={<LuPlus />}
      className={styles.add}
      onClick={onAdd}
      data-testid={testId ? `${testId}-add` : undefined}
    >
      {addLabelNode}
    </Button>
  ) : null;

  return (
    <div data-testid={testId}>
      {items.length === 0 && emptyTitle ? (
        <EmptyState
          title={emptyTitle}
          onClick={!disabled && !addItems ? onAdd : undefined}
          action={addItems ? addButton : undefined}
        />
      ) : null}
      {items.map((item, index) => (
        <Flex
          key={resolveKey(item, index)}
          align="center"
          justify="space-between"
          gap="middle"
          className={styles.row}
        >
          <div className={styles.rowBody}>{renderRow(item, index)}</div>
          {disabled ? null : (
            <Dropdown menu={{ items: menuItems(item, index) }}>
              <Button
                size="small"
                icon={<LuEllipsis />}
                aria-label={intl.formatMessage(
                  { id: "admin.core.collectionManager.actionsFor" },
                  { name: getItemLabel(item, index) },
                )}
              />
            </Dropdown>
          )}
        </Flex>
      ))}
      {items.length === 0 && emptyTitle && addItems ? null : addButton}
      {footer ? <div className={styles.footer}>{footer}</div> : null}
    </div>
  );
}
