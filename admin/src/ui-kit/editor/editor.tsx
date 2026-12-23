"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "zaytra/admin";

export type { EditorProps } from "./editor-core";

export const Editor = dynamic(() => import("./editor-core"), {
  ssr: false,
  loading: () => <Skeleton className="h-8 w-full" style={{ height: 100 }} />,
});
