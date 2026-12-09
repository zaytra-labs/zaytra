"use client";

import { createContext, useContext, type ReactNode } from "react";
import { primeAdminRuntimeConfig } from "./client";
import type { AdminRuntimeConfig } from "./types";

const AdminRuntimeConfigContext = createContext<AdminRuntimeConfig | null>(null);

export function AdminRuntimeConfigProvider({
  config,
  children,
}: {
  config: AdminRuntimeConfig;
  children: ReactNode;
}) {
  // Before rendering children: the Apollo client and other modules read the configuration outside React.
  primeAdminRuntimeConfig(config);
  return (
    <AdminRuntimeConfigContext.Provider value={config}>
      {children}
    </AdminRuntimeConfigContext.Provider>
  );
}

export function useAdminRuntimeConfig(): AdminRuntimeConfig {
  const config = useContext(AdminRuntimeConfigContext);
  if (!config) {
    throw new Error("useAdminRuntimeConfig must be used within AdminRuntimeConfigProvider");
  }
  return config;
}
