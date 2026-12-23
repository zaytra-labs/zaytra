"use client";

import { useState, useMemo, useCallback } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import {
  LuChevronLeft,
  LuChevronRight,
  LuRotateCcw,
  LuRotateCw,
  LuX,
  LuZoomIn,
  LuZoomOut,
} from "react-icons/lu";
import { useIntl } from "react-intl";
import ReactPlayer from "react-player";
import { FileProvider } from "@/graphql/types";

// Generic interface for preview items
export interface IPreviewItem {
  id: string;
  url: string;
  originalName?: string | null;
  provider?: FileProvider | null;
  externalData?: {
    externalId?: string | null;
  } | null;
}

interface MediaPreviewProps<T extends IPreviewItem> {
  items: T[];
  visible: boolean;
  currentIndex: number;
  onClose: () => void;
  onIndexChange: (index: number) => void;
}

const isVideoProvider = (provider?: FileProvider | null): boolean => {
  return provider === FileProvider.Youtube || provider === FileProvider.Vimeo;
};

export function MediaPreview<T extends IPreviewItem>({
  items,
  visible,
  currentIndex,
  onClose,
  onIndexChange,
}: MediaPreviewProps<T>) {
  const intl = useIntl();
  const [zoom, setZoom] = useState(1);
  const [rotate, setRotate] = useState(0);

  // YouTube/Vimeo items show a thumbnail URL as the image source.
  const sources = useMemo(
    () =>
      items.map((item) =>
        isVideoProvider(item.provider) && item.externalData?.externalId
          ? item.provider === FileProvider.Youtube
            ? `https://img.youtube.com/vi/${item.externalData.externalId}/hqdefault.jpg`
            : item.url
          : item.url,
      ),
    [items],
  );

  const go = useCallback(
    (delta: number) => {
      const next = currentIndex + delta;
      if (next >= 0 && next < items.length) {
        setZoom(1);
        setRotate(0);
        onIndexChange(next);
      }
    },
    [currentIndex, items.length, onIndexChange],
  );

  if (!visible || items.length === 0) {
    return null;
  }

  const item = items[currentIndex];
  const isVideo = isVideoProvider(item?.provider);
  const label = (id: string) => intl.formatMessage({ id });
  const tools = [
    ...(items.length > 1
      ? [
          {
            id: "previous",
            icon: <LuChevronLeft />,
            disabled: currentIndex === 0,
            onClick: () => go(-1),
          },
          {
            id: "next",
            icon: <LuChevronRight />,
            disabled: currentIndex === items.length - 1,
            onClick: () => go(1),
          },
        ]
      : []),
    ...(isVideo
      ? []
      : [
          { id: "rotateLeft", icon: <LuRotateCcw />, onClick: () => setRotate((v) => v - 90) },
          { id: "rotateRight", icon: <LuRotateCw />, onClick: () => setRotate((v) => v + 90) },
          {
            id: "zoomOut",
            icon: <LuZoomOut />,
            disabled: zoom <= 0.5,
            onClick: () => setZoom((v) => Math.max(0.5, v - 0.5)),
          },
          {
            id: "zoomIn",
            icon: <LuZoomIn />,
            disabled: zoom >= 3,
            onClick: () => setZoom((v) => Math.min(3, v + 0.5)),
          },
        ]),
  ];

  return (
    <DialogPrimitive.Root
      open={visible}
      onOpenChange={(open) => {
        if (!open) {
          setZoom(1);
          setRotate(0);
          onClose();
        }
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[1080] bg-black/80 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-[1080] flex items-center justify-center p-6 outline-none"
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") {
              go(-1);
            }
            if (event.key === "ArrowRight") {
              go(1);
            }
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              onClose();
            }
          }}
        >
          <div className="flex w-full max-w-240 flex-col items-center gap-4 text-white">
            <div className="z-10 flex w-full items-center justify-between gap-4">
              <DialogPrimitive.Title className="m-0 truncate text-sm font-medium">
                {[item?.originalName, `${currentIndex + 1} / ${items.length}`]
                  .filter(Boolean)
                  .join(" · ")}
              </DialogPrimitive.Title>
              <DialogPrimitive.Close className={toolClass}>
                <LuX />
                <span className="sr-only">{label("admin.core.mediaPreview.close")}</span>
              </DialogPrimitive.Close>
            </div>
            {isVideo && item ? (
              <div className="aspect-video w-full overflow-hidden rounded-xl bg-black">
                <ReactPlayer src={item.url} width="100%" height="100%" controls />
              </div>
            ) : (
              <img
                src={sources[currentIndex]}
                alt={item?.originalName ?? ""}
                className="max-h-[calc(100dvh-12rem)] max-w-full rounded-xl object-contain transition-transform duration-300 select-none"
                style={{ transform: `scale(${zoom}) rotate(${rotate}deg)` }}
                draggable={false}
              />
            )}
            {tools.length > 0 ? (
              <div className="z-10 flex items-center gap-1 rounded-full bg-neutral-900/85 px-2 py-1">
                {tools.map(({ id, icon, disabled, onClick }) => (
                  <button
                    key={id}
                    type="button"
                    className={toolClass}
                    disabled={disabled}
                    aria-label={label(`admin.core.mediaPreview.${id}`)}
                    onClick={onClick}
                  >
                    {icon}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

const toolClass =
  "flex size-8 flex-none cursor-pointer items-center justify-center rounded-md outline-none transition-colors hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white/60 disabled:cursor-not-allowed disabled:opacity-40 [&_svg]:size-4";

// Hook for managing media preview state
export function useMediaPreview<T extends IPreviewItem>(items: T[]) {
  const [visible, setVisible] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);

  const open = useCallback((index: number) => {
    setCurrentIndex(index);
    setVisible(true);
  }, []);

  const close = useCallback(() => {
    setVisible(false);
  }, []);

  const openById = useCallback(
    (id: string) => {
      const index = items.findIndex((item) => item.id === id);
      if (index >= 0) {
        open(index);
      }
    },
    [items, open],
  );

  return {
    visible,
    currentIndex,
    open,
    close,
    openById,
    setCurrentIndex,
  };
}
