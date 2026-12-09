import { formatAdminMessage } from "@/localization";
import { useIntl } from "react-intl";
import { Button, Dropdown } from "antd";
import type { MenuProps } from "antd";
import { LuEllipsis as MoreOutlined, LuPencil as EditOutlined } from "react-icons/lu";

interface IEditActionBaseProps {
  testId?: string;
  loading?: boolean;
  disabled?: boolean;
}

/** A single action: `direct` renders a pencil button, otherwise a menu with a single item */
interface IEditActionSingleProps extends IEditActionBaseProps {
  onEdit: () => void | Promise<void>;
  /** Label: intl key or ready text ("Edit" by default) */
  label?: string;
  direct?: boolean;
  items?: never;
}

/** Several menu items: each item has its own `onClick`; `onEdit`, `label` and `direct` are not needed */
interface IEditActionMenuProps extends IEditActionBaseProps {
  items: NonNullable<MenuProps["items"]>;
  onEdit?: never;
  label?: never;
  direct?: never;
}

export type IEditActionProps = IEditActionSingleProps | IEditActionMenuProps;

export const EditAction = ({
  onEdit,
  label: labelMessage = "admin.core.detailSection.edit",
  testId,
  loading = false,
  disabled = false,
  items,
  direct = false,
}: IEditActionProps) => {
  const adminIntl = useIntl();
  const label = formatAdminMessage(adminIntl, labelMessage);
  const isDisabled = disabled || loading;

  if (!items && direct) {
    return (
      <Button
        size="small"
        icon={<EditOutlined />}
        aria-label={label}
        onClick={() => void onEdit?.()}
        data-testid={testId}
        loading={loading}
        disabled={isDisabled}
      />
    );
  }

  return (
    <Dropdown
      menu={{
        items: items ?? [
          {
            key: "edit",
            label,
            "data-testid": testId ? `${testId}-menu-item` : undefined,
            disabled: isDisabled,
          },
        ],
        onClick: items
          ? undefined
          : () => {
              if (!isDisabled) {
                void onEdit?.();
              }
            },
      }}
      trigger={["click"]}
    >
      <Button
        size="small"
        icon={<MoreOutlined />}
        aria-label={adminIntl.formatMessage({ id: "admin.core.detailSection.actions" })}
        data-testid={testId}
        loading={loading}
        disabled={isDisabled}
      />
    </Dropdown>
  );
};
