import { hostPlatformAuth } from "@/server/auth/platform-auth";
import { authConfigForHost } from "@/server/hosts";

export const runtime = "nodejs";

const route = hostPlatformAuth(authConfigForHost);

export {
  route as GET,
  route as POST,
  route as OPTIONS,
  route as PUT,
  route as PATCH,
  route as DELETE,
};
