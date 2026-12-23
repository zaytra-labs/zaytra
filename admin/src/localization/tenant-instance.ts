"use client";

import { createContext, useContext } from "react";
import type { ApiTenantInstance } from "@/graphql/types";

export const TenantInstanceContext = createContext<ApiTenantInstance | null>(null);

export function useTenantInstance() {
  return useContext(TenantInstanceContext);
}
