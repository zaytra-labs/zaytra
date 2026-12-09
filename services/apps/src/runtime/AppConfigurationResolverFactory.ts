import { Inject, Injectable } from "@nestjs/common";
import type { AppConfigurationResolver } from "@zaytra/app-sdk";
import { AppInstallationStore } from "../control-plane/AppInstallationStore.js";
import { AppContextRunner } from "./AppContextRunner.js";

@Injectable()
export class AppConfigurationResolverFactory {
  constructor(
    @Inject(AppInstallationStore)
    private readonly installations: AppInstallationStore,
  ) {}

  create(appCode: string, contextRunner: AppContextRunner): AppConfigurationResolver {
    return Object.freeze({
      resolve: async (): Promise<Readonly<Record<string, unknown>>> => {
        const context = contextRunner.current();
        if (context.appCode !== appCode) {
          throw new Error(
            `App configuration context mismatch: expected "${appCode}", received "${context.appCode}"`,
          );
        }
        // Lifecycle operations read the current configuration; other work uses the cached context.
        const installation = await this.installations.findContextById(
          context.installationId,
          context.operationId ? { cache: "no-store" } : undefined,
        );
        if (!installation || installation.appCode !== appCode) {
          throw new Error("App installation configuration is not available");
        }
        // The record is shared through the process cache: a deep copy keeps a caller's mutation of
        // nested values out of it, as with the per-call database read before.
        return Object.freeze(structuredClone(installation.configuration));
      },
    });
  }
}
