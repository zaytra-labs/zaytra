"use client";

import { useCallback } from "react";
import { useModalStack } from "@/layouts/modals";
import type { IPickableEntity } from "../types";

interface IUseEntityPickerOptions<T extends IPickableEntity> {
  entityType: string;
  selectionMode?: "single" | "multi";
  initialSelection?: string[];
  excludeIds?: string[];
  maxSelection?: number;
  allowEmptySelection?: boolean;
  queryMeta?: unknown;
  onConfirm: (entities: T[], ids: string[]) => void;
}

/**
 * Hook to open entity picker modal
 *
 * @example
 * ```tsx
 * const { openPicker } = useEntityPicker({
 *   entityType: "media",
 *   onConfirm: (files) => {
 *     console.log("Selected files:", files);
 *   },
 * });
 *
 * return <Button onClick={openPicker}>Select files</Button>;
 * ```
 */
export function useEntityPicker<T extends IPickableEntity>(options: IUseEntityPickerOptions<T>) {
  const { push } = useModalStack();
  const {
    entityType,
    selectionMode = "multi",
    initialSelection = [],
    excludeIds = [],
    maxSelection,
    allowEmptySelection = false,
    queryMeta,
    onConfirm,
  } = options;

  const openPicker = useCallback(() => {
    push("entity-picker", {
      entityType,
      selectionMode,
      initialSelection,
      excludeIds,
      maxSelection,
      allowEmptySelection,
      queryMeta,
      onConfirm,
    });
  }, [
    push,
    entityType,
    selectionMode,
    initialSelection,
    excludeIds,
    maxSelection,
    allowEmptySelection,
    queryMeta,
    onConfirm,
  ]);

  return { openPicker };
}

interface IUseEntityViewerOptions {
  entityType: string;
  title?: string;
  queryMeta?: unknown;
}

/** Opens the picker grid as a read-only, searchable entity browser. */
export function useEntityViewer(options: IUseEntityViewerOptions) {
  const { push } = useModalStack();
  const { entityType, title, queryMeta } = options;

  const openViewer = useCallback(() => {
    push("entity-picker", {
      entityType,
      title,
      viewOnly: true,
      queryMeta,
      onConfirm: () => undefined,
    });
  }, [entityType, push, queryMeta, title]);

  return { openViewer };
}
