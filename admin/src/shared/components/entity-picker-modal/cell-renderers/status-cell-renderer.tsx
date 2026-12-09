"use client";

import { Tag } from "antd";
import type { CustomCellRendererProps } from "ag-grid-react";
import type { IPickableEntity, StatusMap } from "../types";
import { FormattedMessage } from "react-intl";

const DEFAULT_STATUS_MAP: StatusMap = {
  published: {
    label: (
      <FormattedMessage id="admin.core.entityPickerModal.cellRenderers.statusCellRenderer.published" />
    ),
    color: "success",
  },
  draft: {
    label: (
      <FormattedMessage id="admin.core.entityPickerModal.cellRenderers.statusCellRenderer.draft" />
    ),
    color: "default",
  },
  active: {
    label: (
      <FormattedMessage id="admin.core.entityPickerModal.cellRenderers.statusCellRenderer.active" />
    ),
    color: "success",
  },
  inactive: {
    label: (
      <FormattedMessage id="admin.core.entityPickerModal.cellRenderers.statusCellRenderer.inactive" />
    ),
    color: "default",
  },
  archived: {
    label: (
      <FormattedMessage id="admin.core.entityPickerModal.cellRenderers.statusCellRenderer.archived" />
    ),
    color: "warning",
  },
};

interface IStatusCellRendererProps<T extends IPickableEntity> extends CustomCellRendererProps<T> {
  statusMap?: StatusMap;
}

export function StatusCellRenderer<T extends IPickableEntity>({
  value,
  statusMap = DEFAULT_STATUS_MAP,
}: IStatusCellRendererProps<T>) {
  if (!value) {
    return null;
  }

  const status = String(value).toLowerCase();
  const config = statusMap[status] ?? { label: String(value), color: "default" };

  return (
    <Tag variant="outlined" color={config.color}>
      {config.label}
    </Tag>
  );
}
