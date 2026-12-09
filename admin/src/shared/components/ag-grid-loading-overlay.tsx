"use client";

import { provideGlobalGridOptions } from "ag-grid-community";
import { Spin } from "antd";

function AgGridLoadingOverlay() {
  return <Spin />;
}

provideGlobalGridOptions({ loadingOverlayComponent: AgGridLoadingOverlay });

export function AgGridGlobalOptions() {
  return null;
}
