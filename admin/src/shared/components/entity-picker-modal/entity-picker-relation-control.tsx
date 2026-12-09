"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useIntl } from "react-intl";
import { useModalStack } from "@/layouts/modals";
import { FilterValueTrigger } from "@/layouts/filters";
import type { IRelationControlProps, RelationControlComponent } from "@/layouts/filters";
import type { IPickableEntity } from "./types";

/** Names of the selected entities by ID; the hook is called on every render of the control. */
export type UseRelationLabels = (ids: string[]) => ReadonlyMap<string, string>;

/**
 * Relation filter control: opens the entity picker for entity `entity` and shows the selected records
 * as tags joined by `or`, or `""` without a value. For a just-added filter (`autoFocus`) the picker opens immediately.
 */
export function createEntityPickerRelationControl(
  useLabels: UseRelationLabels,
): RelationControlComponent {
  function EntityPickerRelationControl({
    entity,
    value,
    onChange,
    isMultiple,
    autoFocus,
    onSubmit,
  }: IRelationControlProps) {
    const intl = useIntl();
    const { push } = useModalStack();
    const resolvedLabels = useLabels(value);
    const [pickedLabels, setPickedLabels] = useState<Record<string, string>>({});

    const labels = useMemo(
      () => value.map((id) => resolvedLabels.get(id) ?? pickedLabels[id] ?? "…"),
      [pickedLabels, resolvedLabels, value],
    );

    const openPicker = useCallback(() => {
      push("entity-picker", {
        entityType: entity,
        selectionMode: isMultiple ? "multi" : "single",
        initialSelection: value,
        onConfirm: (entities: IPickableEntity[], ids: string[]) => {
          setPickedLabels((current) => ({
            ...current,
            ...Object.fromEntries(entities.map((picked) => [picked.id, picked.title])),
          }));
          onChange(isMultiple ? ids : ids.slice(0, 1));
          onSubmit?.();
        },
      });
    }, [entity, isMultiple, onChange, onSubmit, push, value]);

    // Newly added filters open once, including under StrictMode's repeated effects.
    const openedOnMount = useRef(false);
    useEffect(() => {
      if (autoFocus && !openedOnMount.current) {
        openedOnMount.current = true;
        openPicker();
      }
    }, [autoFocus, openPicker]);

    return (
      <FilterValueTrigger
        labels={labels}
        onOpen={openPicker}
        aria-label={intl.formatMessage({
          id: "admin.core.filters.filterWidget.filterValueControl.select",
        })}
      />
    );
  }

  return EntityPickerRelationControl;
}
