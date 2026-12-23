"use client";

import { provideGlobalGridOptions } from "ag-grid-community";
import { Spinner } from "zaytra/admin";

function AgGridLoadingOverlay() {
  return <Spinner className="size-5 text-muted-foreground" />;
}

provideGlobalGridOptions({ loadingOverlayComponent: AgGridLoadingOverlay });

export function AgGridGlobalOptions() {
  return null;
}
