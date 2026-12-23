import { KernelError } from "@zaytra/service-runtime";
import { Inject, Injectable } from "@nestjs/common";
import type { AppSecretResolver } from "@zaytra/app-sdk";
import { AppInstallationSecretStore } from "../control-plane/AppInstallationSecretStore.js";
import { AppContextRunner } from "./AppContextRunner.js";
import { InjectBroker, type ServiceBroker } from "@zaytra/service-runtime";

@Injectable()
export class AppSecretResolverFactory {
  constructor(
    @Inject(AppInstallationSecretStore)
    private readonly secrets: AppInstallationSecretStore,
    @InjectBroker("apps") private readonly broker: ServiceBroker,
  ) {}

  /** `adminWritable` are the platform-managed names from the manifest; the App never stages them. */
  create(
    appCode: string,
    contextRunner: AppContextRunner,
    adminWritable: ReadonlySet<string>,
  ): AppSecretResolver {
    const actorContext = () => {
      const context = contextRunner.current();
      if (context.appCode !== appCode || context.actor?.type !== "USER" || !context.actor.id) {
        throw new KernelError("APP_EXECUTION_CONTEXT_REQUIRED", "APP_EXECUTION_CONTEXT_REQUIRED");
      }
      return context;
    };
    const authorizedContext = async () => {
      const context = actorContext();
      const result = await this.broker.call<{ allowed: boolean }>("iam.authorize", {
        subject: context.actor?.id,
        organizationId: context.organizationId,
        domain: `project:${context.projectId}`,
        resource: "project.apps",
        action: "write",
      });
      if (!result.allowed) {
        throw new KernelError("ACCESS_REVOKED", "ACCESS_REVOKED");
      }
      return context;
    };
    return Object.freeze({
      stage: async (name: string, value: string) =>
        this.secrets.stage(await authorizedContext(), name, value, adminWritable),
      // IAM is checked once, when the human stages the value. The handle is bound to that
      // installation and actor, so a durable workflow restored with the staging actor can finish
      // after a late recovery or a later permission change without re-authorizing.
      resolveStaged: async (handle: string) => this.secrets.resolveStaged(actorContext(), handle),
      activate: async (handle: string, requestKey: string) =>
        this.secrets.activate(actorContext(), handle, requestKey),
      // Runs as the installation (schedules and workflows may have no human actor): an App can
      // already read its own secrets, so removing one needs no IAM check. Apps expose manual
      // removal of key generations behind host.authorize in their own Admin surface.
      revoke: async (name: string): Promise<void> => {
        const context = contextRunner.current();
        if (context.appCode !== appCode) {
          throw new KernelError("APP_EXECUTION_CONTEXT_REQUIRED", "APP_EXECUTION_CONTEXT_REQUIRED");
        }
        return this.secrets.revoke(context, name);
      },
      revision: async (): Promise<string> => {
        const context = contextRunner.current();
        if (context.appCode !== appCode) {
          throw new KernelError("APP_EXECUTION_CONTEXT_REQUIRED", "APP_EXECUTION_CONTEXT_REQUIRED");
        }
        return this.secrets.revision(context.installationId, appCode);
      },
      resolve: async (name: string): Promise<string> => {
        const context = contextRunner.current();
        if (context.appCode !== appCode) {
          throw new Error(
            `App secret context mismatch: expected "${appCode}", received "${context.appCode}"`,
          );
        }
        return this.secrets.resolve(context.installationId, appCode, name);
      },
    });
  }
}
