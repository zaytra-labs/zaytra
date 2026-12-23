/**
 * @e2eScope Windows
 * @e2e UI-shmd — Ask before a changed window closes and keep a saving one open
 */
"use client";

import { IntlScopeBoundary } from "@/localization/scope-boundary";

import { ReactNode, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";

import { ModalStackProvider } from "./provider";
import { ModalFrame } from "./modal-frame";
import { useRestoreFocus } from "./use-restore-focus";
import { modalStackRegistry } from "../registry/modal-registry";
import { useModalStackStore } from "../store/modals";
import type { IModalStackItem, IModalStackContext } from "../types";
import { useIntl } from "react-intl";
import { cn, Spinner, useConfirm } from "zaytra/admin";
import "./modal-stack.css";

interface IModalStackItemProps {
  children?: ReactNode;
  level: number;
  totalCount: number;
  item: IModalStackItem;
}

const SCALE_FACTOR = 0.1;
/** Outer gap of the stack modal (16px) and the step of the stacked offset (8px). */
const GAP = 16;
const STACK_OFFSET = 8;
/** Exit animation of the content; the item is removed from the store after it. */
const CLOSE_ANIMATION_MS = 250;

/** Geometry of a stack level: the active modal on top, the one behind it scaled down, deeper ones hidden. */
function stackGeometry(hasChildren: boolean, depth: number, totalCount: number) {
  const scale = hasChildren ? 1 - SCALE_FACTOR * depth : 1;
  const translateY = hasChildren ? -STACK_OFFSET * depth : 0;
  const opacity = depth >= 2 ? 0 : 1;
  // The active modal gets 24px top padding when there is more than one modal in the stack.
  const topPadding = depth === 0 && totalCount > 1 ? 24 : GAP;
  return { scale, translateY, opacity, topPadding };
}

// ============================================================================
// Component
// ============================================================================

/**
 * Modal stack item wrapper component
 * Handles individual item rendering with stacking effects
 */
export const ModalStackItem = ({
  children = null,
  level,
  totalCount,
  item,
}: IModalStackItemProps) => {
  const adminIntl = useIntl();
  const { type, uuid, isDirty, isSaving = false } = item;
  const [isOpen, setIsOpen] = useState(true);
  const confirmingRef = useRef(false);
  useRestoreFocus();
  const confirm = useConfirm();
  const contentRef = useRef<HTMLDivElement>(null);
  // The item and everything stacked above it when closing began. A modal opened during the exit
  // animation is not part of the set and stays open.
  const closingRef = useRef<string[]>([]);

  const removeItems = useModalStackStore((state) => state.remove);
  const setDirty = useModalStackStore((state) => state.setDirty);
  const setSaving = useModalStackStore((state) => state.setSaving);
  const updatePayload = useModalStackStore((state) => state.updatePayload);
  // Closing this item also closes everything stacked above it, so unsaved changes
  // (or a running save) in any descendant must block or confirm the close.
  const descendantDirty = useModalStackStore((state) => {
    const idx = state.items.findIndex((it) => it.uuid === uuid);
    return idx >= 0 && state.items.slice(idx + 1).some((it) => it.isDirty);
  });
  const descendantSaving = useModalStackStore((state) => {
    const idx = state.items.findIndex((it) => it.uuid === uuid);
    return idx >= 0 && state.items.slice(idx + 1).some((it) => it.isSaving);
  });
  const hasChildren = !!children;
  const depth = totalCount - level - 1;
  const definition = modalStackRegistry.get(type);
  const closeBlocked = isSaving || descendantSaving;

  const geometry = stackGeometry(hasChildren, depth, totalCount);

  const remove = useCallback(() => {
    removeItems(closingRef.current);
    closingRef.current = [];
  }, [removeItems]);

  const close = useCallback(() => {
    const { items } = useModalStackStore.getState();
    closingRef.current = items
      .slice(items.findIndex((it) => it.uuid === uuid))
      .map((it) => it.uuid);
    setIsOpen(false);
  }, [uuid]);

  // The item leaves the store after the exit animation (or right away if animations are off).
  useEffect(() => {
    if (isOpen) {
      return;
    }
    const timer = window.setTimeout(remove, CLOSE_ANIMATION_MS + 50);
    return () => window.clearTimeout(timer);
  }, [isOpen, remove]);

  const onPop = async () => {
    if (closeBlocked || confirmingRef.current) {
      return;
    }

    if (isDirty || descendantDirty) {
      confirmingRef.current = true;
      let result: boolean;
      try {
        result = await confirm({
          okText: adminIntl.formatMessage({ id: "admin.core.modal.leave" }),
          cancelText: adminIntl.formatMessage({ id: "admin.core.modal.stay" }),
          testId: "modal-leave",
          title: adminIntl.formatMessage({
            id: "admin.core.modal.unsavedChanges",
          }),
          content: adminIntl.formatMessage({
            id: isDirty
              ? "admin.core.modal.unsavedChangesMessage"
              : "admin.core.modal.unsavedChildChangesMessage",
          }),
        });
      } finally {
        confirmingRef.current = false;
      }

      if (!result) {
        return;
      }
    }

    close();
  };

  const onSetDirty = useCallback((dirty: boolean) => setDirty(uuid, dirty), [setDirty, uuid]);
  const onSetSaving = useCallback((saving: boolean) => setSaving(uuid, saving), [setSaving, uuid]);
  const onUpdatePayload = useCallback(
    (payload: Record<string, unknown>) => updatePayload(uuid, payload),
    [updatePayload, uuid],
  );

  const contextValue: IModalStackContext = {
    uuid,
    type,
    payload: item.payload,
    isDirty: isDirty ?? false,
    isSaving,
    pop: onPop,
    forcePop: close,
    setDirty: onSetDirty,
    setSaving: onSetSaving,
    updatePayload: onUpdatePayload,
  };

  if (!definition) {
    console.error(`[ModalStackItem] Unknown item type: ${type}`);
    return null;
  }

  const Component = definition.component;
  const compact = definition.presentation === "dialog";
  const spinner = (
    <div className="flex items-center justify-center flex-1" aria-busy="true">
      <Spinner className="size-5 text-muted-foreground" />
    </div>
  );
  const loadingFallback = compact ? (
    spinner
  ) : (
    <ModalFrame
      title={adminIntl.formatMessage({ id: "admin.core.modalFrame.regionLabel" })}
      submit={null}
    >
      {spinner}
    </ModalFrame>
  );

  const blockWhileSaving = (event: Event) => {
    if (closeBlocked) {
      event.preventDefault();
    }
  };

  return (
    <DialogPrimitive.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) {
          void onPop();
        }
      }}
    >
      <DialogPrimitive.Portal>
        {level === 0 ? (
          <DialogPrimitive.Overlay className="modal-stack-mask fixed inset-0 z-[1000] bg-black/45" />
        ) : null}
        <div
          className={cn(
            "fixed inset-0 z-[1000] flex justify-center transition-[transform,opacity] duration-300 ease-out",
            compact ? "items-center" : "items-start",
          )}
          style={{
            padding: `${geometry.topPadding}px ${GAP}px ${GAP}px`,
            transform: `scale(${geometry.scale}) translateY(${geometry.translateY}px)`,
            transformOrigin: "top center",
            pointerEvents: hasChildren ? "none" : "auto",
            opacity: geometry.opacity,
          }}
        >
          <DialogPrimitive.Content
            ref={contentRef}
            aria-describedby={undefined}
            className={cn(
              "modal-stack-content relative shadow-lg outline-none",
              compact
                ? "max-h-full w-full max-w-md overflow-y-auto rounded-xl border bg-background p-6"
                : "overflow-hidden rounded-lg bg-muted p-0",
            )}
            style={
              compact
                ? undefined
                : {
                    height: `calc(100vh - ${geometry.topPadding + GAP}px)`,
                    width: `calc(100vw - ${GAP * 2}px)`,
                  }
            }
            onOpenAutoFocus={(event) => {
              // Like before: the dialog itself takes focus unless the content focused a field.
              event.preventDefault();
              if (!contentRef.current?.contains(document.activeElement)) {
                contentRef.current?.focus({ preventScroll: true });
              }
            }}
            // Focus is returned by `useRestoreFocus`, which keeps focus moved by the opener.
            onCloseAutoFocus={(event) => event.preventDefault()}
            onEscapeKeyDown={blockWhileSaving}
            onPointerDownOutside={(event) => {
              const target = event.target as HTMLElement | null;
              if (closeBlocked || target?.closest("[data-sonner-toaster]")) {
                event.preventDefault();
              }
            }}
            onInteractOutside={(event) => {
              if ((event.target as HTMLElement | null)?.closest("[data-sonner-toaster]")) {
                event.preventDefault();
              }
            }}
            onAnimationEnd={(event) => {
              if (!isOpen && event.target === event.currentTarget) {
                remove();
              }
            }}
          >
            <DialogPrimitive.Title className="sr-only">
              {adminIntl.formatMessage({ id: "admin.core.modalFrame.regionLabel" })}
            </DialogPrimitive.Title>
            <div className="h-full">
              <ModalStackProvider value={contextValue}>
                <Suspense fallback={loadingFallback}>
                  <IntlScopeBoundary
                    scopes={["core", ...(definition.localization?.scopes ?? [])]}
                    fallback={loadingFallback}
                  >
                    <Component />
                  </IntlScopeBoundary>
                </Suspense>
              </ModalStackProvider>
            </div>
            {children}
          </DialogPrimitive.Content>
        </div>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
};
