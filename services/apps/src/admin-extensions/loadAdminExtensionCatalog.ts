import { Logger } from "@nestjs/common";
import { AppManifestSchema } from "@zaytra/app-sdk";
import { findResource } from "@zaytra/rbac";
import { collectContributions, getServiceDeclarations } from "@zaytra/service-config";
import { loadAdminExtensions, loadUnitRegistry } from "@zaytra/service-config/platform";
import { discoverApps } from "../runtime/app-discovery.js";
import {
  buildAdminExtensionCatalog,
  type AdminExtensionAppSource,
  type AdminExtensionCatalogEntry,
} from "./AdminExtensionCatalog.js";

const logger = new Logger("AdminExtensionCatalog");

/**
 * Process catalog of admin extensions: `contributions.adminUi` of all services, the `admin` field
 * of enabled Apps' manifests and the project's built modules. Built once at API startup.
 */
let catalog: Promise<readonly AdminExtensionCatalogEntry[]> | undefined;

export function loadAdminExtensionCatalog() {
  return (catalog ??= discoverCatalog().catch((error) => {
    catalog = undefined;
    throw error;
  }));
}

async function discoverCatalog(): Promise<readonly AdminExtensionCatalogEntry[]> {
  const apps = (await discoverApps()).map(({ definition }): AdminExtensionAppSource => {
    const manifest = AppManifestSchema.parse(definition.manifest);
    return manifest.schemaVersion === 2
      ? {
          code: manifest.code,
          version: manifest.version,
          icon: manifest.icon,
          admin: manifest.admin,
        }
      : { code: manifest.code, version: manifest.version };
  });
  return buildAdminExtensionCatalog({
    contributions: collectContributions("adminUi"),
    apps,
    built: loadAdminExtensions(),
    units: loadUnitRegistry(),
    configuredServices: new Set(getServiceDeclarations().map(({ service }) => service)),
    ownsCapability: (owner, key) =>
      getServiceDeclarations().some(
        ({ service, contributions }) =>
          service === owner && contributions?.rbac?.operator?.capabilities.includes(key),
      ),
    isKnownPermission: ({ resource, action }) =>
      (findResource(resource)?.actions as readonly string[] | undefined)?.includes(action) ?? false,
    warn: (message) => logger.warn(message),
  });
}
