import { headers } from "next/headers";
import type { AdminSurface } from "@/runtime-config/types";
import { opsConfigForHost } from "./index";

/** The surface of the current request, by its host. Server components and pages only. */
export async function requestSurface(): Promise<AdminSurface> {
  return opsConfigForHost((await headers()).get("host")) ? "ops" : "tenant";
}
