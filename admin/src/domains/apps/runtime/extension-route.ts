import type { AdminExtensionDescriptor } from "zaytra/admin";

interface ExtensionPathInput {
  orgName: string;
  projectName: string;
  descriptor: Pick<AdminExtensionDescriptor, "owner" | "module">;
  path?: string;
}

/** URL segment of an extension page: `apps/<code>` for an App, `modules/<module>` for a service module. */
export function extensionRouteSegment(
  descriptor: Pick<AdminExtensionDescriptor, "owner" | "module">,
): string {
  return descriptor.owner.kind === "app"
    ? `apps/${encodeURIComponent(descriptor.owner.code)}`
    : `modules/${encodeURIComponent(descriptor.module)}`;
}

/** Extension key from the page route parameters. */
export function extensionKeyFromRoute(kind: "app" | "service", code: string): string {
  return kind === "app" ? `app:${code}` : `service:${code}`;
}

export function createExtensionPath({
  orgName,
  projectName,
  descriptor,
  path = "",
}: ExtensionPathInput): string {
  const prefix = `/${encodeURIComponent(orgName)}/${encodeURIComponent(
    projectName,
  )}/${extensionRouteSegment(descriptor)}`;
  const suffix = path
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/");

  return suffix ? `${prefix}/${suffix}` : prefix;
}
