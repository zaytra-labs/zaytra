import type { ApiUser } from "@/graphql/types";
import type { AuthError } from "../protocol";

export interface AuthContextValue {
  user: ApiUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: AuthError | null;
  refetch: () => Promise<void>;
}
