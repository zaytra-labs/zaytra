"use client";

import type { ReactNode } from "react";
import { Flex } from "antd";
import { Section, type SectionProps } from "zaytra/admin";
import { EditAction } from "./edit-action";

interface IDetailSectionBaseProps extends Omit<SectionProps, "actions"> {
  editTestId?: string;
  editDisabled?: boolean;
  editLoading?: boolean;
  /** Additional actions to the left of the edit button */
  actions?: ReactNode;
}

interface IDetailSectionEditProps extends IDetailSectionBaseProps {
  /** Open section editing; without it the edit button is not rendered */
  onEdit?: () => void | Promise<void>;
  /** Button label: intl key or text ("Edit" by default) */
  editLabel?: string;
  /** A direct button instead of a menu */
  editDirect?: boolean;
  editItems?: never;
}

interface IDetailSectionMenuProps extends IDetailSectionBaseProps {
  /** Menu items, if the section has several editable parts */
  editItems: NonNullable<Parameters<typeof EditAction>[0]["items"]>;
  onEdit?: never;
  editLabel?: never;
  editDirect?: never;
}

export type IDetailSectionProps = IDetailSectionEditProps | IDetailSectionMenuProps;

/**
 * Entity card section with an edit button (I2): `Section` + `EditAction`.
 * Without `onEdit` and `editItems` the button is not rendered. All detail card sections are built on it
 * so that the header and the action look the same.
 */
export function DetailSection({
  onEdit,
  editLabel,
  editTestId,
  editDisabled,
  editLoading,
  editItems,
  editDirect,
  actions,
  ...section
}: IDetailSectionProps) {
  const common = { testId: editTestId, disabled: editDisabled, loading: editLoading };
  let edit: ReactNode = null;
  if (editItems?.length) {
    edit = <EditAction {...common} items={editItems} />;
  } else if (onEdit) {
    edit = <EditAction {...common} onEdit={onEdit} label={editLabel} direct={editDirect} />;
  }

  return (
    <Section
      {...section}
      actions={
        actions && edit ? (
          <Flex align="center" gap={8}>
            {actions}
            {edit}
          </Flex>
        ) : (
          (actions ?? edit)
        )
      }
    />
  );
}
