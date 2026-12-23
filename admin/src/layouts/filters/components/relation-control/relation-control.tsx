"use client";

import { useIntl } from "react-intl";
import type { IRelationControlProps } from "../../core/types";
import { useRelationControl } from "./relation-controls-context";
import { Input } from "zaytra/admin";

/**
 * Relation control selected by `entity` from RelationControlsProvider.
 */
export const RelationControl = (props: IRelationControlProps) => {
  const intl = useIntl();
  const Control = useRelationControl(props.entity);

  if (!Control) {
    return (
      <Input
        className="h-8 border-0 shadow-none focus-visible:ring-0"
        disabled
        placeholder={intl.formatMessage(
          { id: "admin.core.filters.relationControl.noControlForValue0" },
          { value0: props.entity },
        )}
      />
    );
  }

  return <Control {...props} />;
};
