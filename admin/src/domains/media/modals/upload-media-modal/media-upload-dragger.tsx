"use client";

import { useRef, useState, type ReactNode } from "react";
import { cn } from "zaytra/admin";

const styles = {
  dragger:
    "flex w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-transparent bg-muted px-6 py-10 transition-colors outline-none hover:border-input focus-visible:ring-[3px] focus-visible:ring-ring/50",
  dragging: "border-dashed border-foreground",
  icon: "text-3xl text-muted-foreground",
  title: "m-0 text-center text-sm font-medium",
  hint: "m-0 text-center text-sm text-muted-foreground",
  browseLink: "text-foreground underline underline-offset-4",
};

interface MediaUploadDraggerProps {
  icon: ReactNode;
  title: ReactNode;
  hint: ReactNode;
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  /** Called once per selection with every chosen or dropped file */
  onFiles: (files: File[]) => void;
}

/** Drop zone with a file dialog on click, Enter or Space. */
export function MediaUploadDragger({
  icon,
  title,
  hint,
  accept,
  multiple,
  disabled,
  onFiles,
}: MediaUploadDraggerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const open = () => {
    if (!disabled) {
      inputRef.current?.click();
    }
  };
  const take = (list: FileList | null) => {
    const files = Array.from(list ?? []);
    if (files.length) {
      onFiles(multiple ? files : files.slice(0, 1));
    }
  };

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled || undefined}
      className={cn(styles.dragger, dragging && styles.dragging)}
      onClick={open}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          open();
        }
      }}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        if (!disabled) {
          take(event.dataTransfer.files);
        }
      }}
    >
      <span className={styles.icon}>{icon}</span>
      <p className={styles.title}>{title}</p>
      <p className={styles.hint}>{hint}</p>
      <input
        ref={inputRef}
        type="file"
        hidden
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => {
          take(event.target.files);
          event.target.value = "";
        }}
      />
    </div>
  );
}

export function MediaUploadDraggerBrowseLink({ children }: { children: ReactNode }) {
  return <span className={styles.browseLink}>{children}</span>;
}
