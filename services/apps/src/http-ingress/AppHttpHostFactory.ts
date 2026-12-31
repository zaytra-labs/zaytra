import { KernelError } from "@zaytra/service-runtime";
import { instant, fromEpochMilliseconds } from "@zaytra/drizzle-query/time";
import { Inject, Injectable } from "@nestjs/common";
import type { AppManifest, AppHttpHost } from "@zaytra/app-sdk";
import { AppInstallationReceiverTokenStore } from "../control-plane/AppInstallationReceiverTokenStore.js";
import type { AppContextRunner } from "../runtime/AppContextRunner.js";
import { AppsCapabilityErrorCodes } from "@zaytra/broker-contracts";
import { appsHttpConfiguration } from "./AppsHttpIngressConfiguration.js";
import { AppHttpHostError } from "./AppHttpHostError.js";
@Injectable()
export class AppHttpHostFactory {
  constructor(
    @Inject(AppInstallationReceiverTokenStore)
    private readonly tokens: AppInstallationReceiverTokenStore,
  ) {}
  create(manifest: AppManifest, runner: AppContextRunner): AppHttpHost {
    return Object.freeze({
      publicUrl: async (path: string, options: { validUntil: string | null }) => {
        if (!manifest.http.public) {
          throw new KernelError("APP_HTTP_SURFACE_NOT_DECLARED", "APP_HTTP_SURFACE_NOT_DECLARED");
        }
        const config = appsHttpConfiguration();
        if (path.length > 512 || !/^\/(?:[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)?$/.test(path)) {
          throw new KernelError("APP_HTTP_PATH_INVALID", "APP_HTTP_PATH_INVALID");
        }
        const now = Date.now();
        let until: string | null;
        try {
          until = options.validUntil === null ? null : instant(options.validUntil);
          if (until !== null && until < fromEpochMilliseconds(now)) {
            throw new RangeError();
          }
        } catch {
          throw new KernelError("APP_HTTP_URL_EXPIRY_INVALID", "APP_HTTP_URL_EXPIRY_INVALID");
        }
        // A lease beyond the ceiling is refused, not shortened: the App must not promise the
        // provider a callback URL the platform will stop accepting before validUntil.
        if (until !== null && until > fromEpochMilliseconds(now + config.max_public_url_lease_ms)) {
          throw new AppHttpHostError(AppsCapabilityErrorCodes.httpLeaseUnavailable);
        }
        let context;
        try {
          context = runner.current();
        } catch {
          throw new KernelError("APP_EXECUTION_CONTEXT_REQUIRED", "APP_EXECUTION_CONTEXT_REQUIRED");
        }
        if (context.appCode !== manifest.code) {
          throw new KernelError("APP_EXECUTION_CONTEXT_REQUIRED", "APP_EXECUTION_CONTEXT_REQUIRED");
        }
        const token = await this.tokens.leaseActiveUrl(context.installationId, until);
        return `${config.public_base_url}/apps/${manifest.code}/${context.installationId}/${token}${path}`;
      },
    });
  }
}
