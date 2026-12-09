"use client";

import { Input } from "antd";
import { useIntl } from "react-intl";
import type { IRelationControlProps } from "../../core/types";
import { useRelationControl } from "./relation-controls-context";

/**
 * Relation control selected by `entity` from RelationControlsProvider.
 */
export const RelationControl = (props: IRelationControlProps) => {
  const intl = useIntl();
  const Control = useRelationControl(props.entity);

  if (!Control) {
    return (
      <Input
        disabled
        size="small"
        placeholder={intl.formatMessage(
          { id: "admin.core.filters.relationControl.noControlForValue0" },
          { value0: props.entity },
        )}
        variant="borderless"
      />
    );
  }

  return <Control {...props} />;
};
