import { ReverificationDialog } from "./components/reverification.js";
import { AuthContextProvider, type ZaytraAuthProviderProps } from "./provider.js";

/**
 * Restores the session from the cookie, provides it to the components and hooks, and mounts the
 * dialogs the components open, such as reverification. The equivalent of `<ClerkProvider>`.
 */
export function ZaytraAuthProvider({ children, ...props }: ZaytraAuthProviderProps) {
  return (
    <AuthContextProvider {...props}>
      {children}
      <ReverificationDialog />
    </AuthContextProvider>
  );
}
