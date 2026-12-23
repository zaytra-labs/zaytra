export async function register() {
  // The shell does not use the Edge runtime: the configuration is read from zaytra.yml via the file system.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { getAdminAuthConfig } = await import("@zaytra/service-config/admin-shell");
    getAdminAuthConfig();
    // An error in zaytra.yml surfaces at startup: Next does not prepare the server and responds with 500.
    const { registerSentry } = await import("../sentry.server.config");
    await registerSentry();
  }
}
export { onRequestError } from "./observability/sentry";
