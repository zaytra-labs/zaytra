"use client";

import type { CSSProperties, ReactNode } from "react";
import { Avatar, AvatarFallback, cn } from "zaytra/admin";

export interface TableCoverImageProps {
  src?: string | null;
  alt: string;
  fallbackIcon: ReactNode;
  size?: number;
  className?: string;
  style?: CSSProperties;
}

const baseStyle: CSSProperties = {
  borderRadius: 4,
  flexShrink: 0,
};

export function TableCoverImage({
  src,
  alt,
  fallbackIcon,
  size = 40,
  className,
  style,
}: TableCoverImageProps) {
  const mergedStyle = {
    ...baseStyle,
    ...style,
  };

  if (src) {
    return (
      <img
        src={src}
        alt={alt}
        width={size}
        height={size}
        className={className}
        style={{ ...mergedStyle, width: size, height: size, objectFit: "cover" }}
      />
    );
  }

  return (
    <Avatar
      className={cn("size-8 rounded-md", className)}
      style={{ ...mergedStyle, width: size, height: size }}
    >
      <AvatarFallback>{fallbackIcon}</AvatarFallback>
    </Avatar>
  );
}
