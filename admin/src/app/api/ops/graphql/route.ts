import { surfaceForHost } from "@/server/hosts";
import { handleOpsGraphql } from "@/server/ops/gateway";

export const runtime = "nodejs";

function route(request: Request) {
  const surface = surfaceForHost(request.headers.get("host"));
  if (surface.kind !== "ops") {
    return Response.json({ code: "NOT_FOUND" }, { status: 404 });
  }
  return handleOpsGraphql(request, surface.config);
}

export {
  route as GET,
  route as POST,
  route as OPTIONS,
  route as PUT,
  route as PATCH,
  route as DELETE,
};
