"use client";

import type { CustomCellRendererProps } from "ag-grid-react";
import type { IPickableEntity, StatusMap } from "../types";
import { FormattedMessage } from "react-intl";
import { Badge } from "zaytra/admin";

const DEFAULT_STATUS_MAP: StatusMap = {
  published: {
    label: (
      <FormattedMessage id="admin.core.entityPickerModal.cellRenderers.statusCellRenderer.published" />
    ),
    variant: "success",
  },
  draft: {
    label: (
      <FormattedMessage id="admin.core.entityPickerModal.cellRenderers.statusCellRenderer.draft" />
    ),
    variant: "muted",
  },
  active: {
    label: (
      <FormattedMessage id="admin.core.entityPickerModal.cellRenderers.statusCellRenderer.active" />
    ),
    variant: "success",
  },
  inactive: {
    label: (
      <FormattedMessage id="admin.core.entityPickerModal.cellRenderers.statusCellRenderer.inactive" />
    ),
    variant: "muted",
  },
  archived: {
    label: (
      <FormattedMessage id="admin.core.entityPickerModal.cellRenderers.statusCellRenderer.archived" />
    ),
    variant: "warning",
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
  const config = statusMap[status] ?? { label: String(value), variant: "muted" };

  return <Badge variant={config.variant}>{config.label}</Badge>;
}
