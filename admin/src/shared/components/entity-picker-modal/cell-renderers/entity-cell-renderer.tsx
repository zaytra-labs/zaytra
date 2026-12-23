"use client";

import type { ReactNode } from "react";
import { LuImage as PictureOutlined } from "react-icons/lu";
import type { CustomCellRendererProps } from "ag-grid-react";
import type { IPickableEntity } from "../types";
import { TableCoverImage } from "@/shared/components/table-cover-image";
import { Text } from "zaytra/admin";

const styles = {
  image: "rounded-xs object-cover shrink-0",
  title: "leading-[1.3]",
};

export function EntityCellRenderer<T extends IPickableEntity>(
  props: CustomCellRendererProps<T> & { fallbackIcon?: ReactNode },
) {
  const { data, fallbackIcon = <PictureOutlined /> } = props;

  if (!data) {
    return null;
  }

  return (
    <div className="flex gap-2 items-center">
      <TableCoverImage
        src={data.image ?? null}
        alt={data.title}
        fallbackIcon={fallbackIcon}
        className={styles.image}
      />
      <Text strong className={styles.title}>
        {data.title}
      </Text>
    </div>
  );
}
