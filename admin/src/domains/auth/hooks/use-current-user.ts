"use client";

import { useAuth } from "./use-auth";

export function useCurrentUser() {
  const { user, isLoading, error, refetch } = useAuth();
  return { user, loading: isLoading, error, refetch };
}
