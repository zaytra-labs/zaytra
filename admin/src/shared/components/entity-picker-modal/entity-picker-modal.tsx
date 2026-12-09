"use client";

import { useState, useCallback, useEffect } from "react";
import { Typography } from "antd";
import { ModalFrame, useModalStackContext } from "@/layouts/modals";
import { EntityPickerContent } from "./entity-picker-content";
import {
  getEntityPickerConfig,
  hasEntityPickerConfigLoader,
  loadEntityPickerConfig,
} from "./configs";

// The media config is registered here; domain configs are loaded via the modal registry.
import "./configs/media-picker-config";
import type { IEntityPickerPayload, IPickableEntity } from "./types";
import { useIntl } from "react-intl";

export function EntityPickerModal() {
  const adminIntl = useIntl();
  const { payload, forcePop } = useModalStackContext();
  const typedPayload = payload as unknown as IEntityPickerPayload;
  const {
    entityType,
    title,
    viewOnly = false,
    selectionMode = "multi",
    initialSelection = [],
    excludeIds = [],
    maxSelection,
    allowEmptySelection = false,
    queryMeta,
    onConfirm,
  } = typedPayload;

  const config = getEntityPickerConfig(entityType);
  const [configLoadDone, setConfigLoaded] = useState(false);
  const loadingConfig = !config && !configLoadDone && hasEntityPickerConfigLoader(entityType);

  useEffect(() => {
    if (loadingConfig) {
      void loadEntityPickerConfig(entityType).finally(() => setConfigLoaded(true));
    }
  }, [entityType, loadingConfig]);
  const [selectedIds, setSelectedIds] = useState<string[]>(initialSelection);
  const [selectedEntities, setSelectedEntities] = useState<IPickableEntity[]>([]);

  const handleSelectionChange = useCallback((ids: string[], entities: IPickableEntity[]) => {
    setSelectedIds(ids);
    setSelectedEntities(entities);
  }, []);

  const handleConfirm = useCallback(() => {
    onConfirm(selectedEntities, selectedIds);
    forcePop();
  }, [selectedEntities, selectedIds, onConfirm, forcePop]);

  if (!config) {
    return (
      <ModalFrame
        title={adminIntl.formatMessage({ id: "admin.core.entityPickerModal.error" })}
        submit={null}
        status={loadingConfig ? "loading" : "error"}
        error={`${adminIntl.formatMessage({
          id: "admin.core.entityPickerModal.unknownEntityType",
        })} ${entityType}`}
      />
    );
  }

  const entityNamePlural = adminIntl.formatMessage({ id: config.entityNamePlural });

  return (
    <ModalFrame
      title={
        title ??
        (viewOnly
          ? entityNamePlural
          : adminIntl.formatMessage(
              {
                id: "admin.core.shared.components.entity.picker.modal.entity.picker.modal.select.entity",
              },
              { entity: entityNamePlural },
            ))
      }
      headerExtra={
        <>
          {!viewOnly && selectedIds.length > 0 ? (
            <Typography.Text type="secondary" data-testid="entity-picker-selected-count">
              {adminIntl.formatMessage(
                { id: "admin.core.entityPickerModal.selectedCount" },
                { count: selectedIds.length },
              )}
            </Typography.Text>
          ) : null}
          {config.HeaderExtra ? <config.HeaderExtra /> : null}
        </>
      }
      submit={
        viewOnly
          ? null
          : {
              kind: "confirm",
              onClick: handleConfirm,
              disabled: !allowEmptySelection && selectedIds.length === 0,
            }
      }
    >
      <EntityPickerContent
        config={config}
        selectionMode={selectionMode}
        viewOnly={viewOnly}
        initialSelection={initialSelection}
        excludeIds={excludeIds}
        maxSelection={maxSelection}
        queryMeta={queryMeta}
        onSelectionChange={handleSelectionChange}
      />
    </ModalFrame>
  );
}
