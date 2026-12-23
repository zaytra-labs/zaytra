import { registerAppReadiness } from "@zaytra/app-sdk";
import { smtpManifest } from "../app.manifest.js";
import type {
  AppHostContext,
  AppInstallInput,
  AppRuntimeHealth,
  AppUninstallInput,
  AppUpdateInput,
  ZaytraApp,
} from "@zaytra/app-sdk";
import type {
  NotificationDeliveryInput,
  NotificationDeliveryReceipt,
} from "@zaytra/broker-contracts";
import { parseSmtpConfiguration, parseSmtpDeploymentPolicy } from "./configuration.js";
import {
  SmtpConnectionService,
  SmtpCredentialCrypto,
  SmtpRepository,
  type SmtpConnectionScope,
} from "./connections/index.js";
import { deliverEmail as sendEmail } from "./delivery.js";

export class SmtpApp implements ZaytraApp {
  readonly repository: SmtpRepository;
  readonly connections: SmtpConnectionService;

  constructor(private readonly host: AppHostContext) {
    this.repository = SmtpRepository.create(host.databaseClient);
    this.connections = new SmtpConnectionService(
      this.repository,
      SmtpCredentialCrypto.fromEnvironment(),
      parseSmtpDeploymentPolicy(host.config),
    );
  }

  register(): void {
    registerAppReadiness(this.host, smtpManifest, async () => {
      const scope = this.scope();
      const connection = await this.connections.findActiveSecret(scope);
      const base = {
        mode: null,
        checkedAt: null,
        configurationRevision: connection
          ? `${connection.id}:${connection.updatedAt}`
          : "smtp:unconfigured",
      };
      if (!connection) {
        return { ...base, status: "NOT_CONFIGURED", reasonCode: "SMTP_ACTIVE_CONNECTION_REQUIRED" };
      }
      try {
        parseSmtpConfiguration(
          {
            host: connection.host,
            port: connection.port,
            security: connection.security,
            ...(connection.username ? { username: connection.username } : {}),
          },
          parseSmtpDeploymentPolicy(this.host.config),
        );
        if (connection.username && !this.connections.resolvePassword(scope, connection)) {
          return {
            ...base,
            status: "NOT_CONFIGURED",
            reasonCode: "SMTP_CONNECTION_PASSWORD_REQUIRED",
          };
        }
        return { ...base, status: "READY", reasonCode: null };
      } catch {
        return { ...base, status: "INVALID", reasonCode: "SMTP_CONFIGURATION_INVALID" };
      }
    });
    this.host.broker.registerWorkflow("install", {
      run: (input: unknown) => {
        const install = input as AppInstallInput;
        return { status: "installed", version: install.version };
      },
    });
    this.host.broker.registerWorkflow("update", {
      run: (input: unknown) => {
        const update = input as AppUpdateInput;
        return { status: "updated", version: update.targetVersion };
      },
    });
    this.host.broker.registerWorkflow("uninstall", {
      run: async (input: unknown) => {
        const uninstall = input as AppUninstallInput;
        await this.connections.disconnectAll(this.scope());
        return { status: "uninstalled", version: uninstall.version };
      },
    });
    this.host.broker.register("suspend", () => ({ status: "suspended" }));
    this.host.broker.register("resume", () => ({ status: "active" }));
    this.host.broker.register("health", () => ({
      status: "healthy",
    }));
    this.host.broker.register<NotificationDeliveryInput, NotificationDeliveryReceipt>(
      "deliver",
      (input) => this.deliver(input),
    );
    this.host.broker.register("getCapabilities", () => ({ channels: ["EMAIL"] }));
  }

  start(): void {}

  stop(): void {
    this.host.logger.log("SMTP App stopped");
  }

  async health(): Promise<AppRuntimeHealth> {
    return { status: "healthy" };
  }

  private async deliver(
    input: NotificationDeliveryInput | undefined,
  ): Promise<NotificationDeliveryReceipt> {
    if (!input || input.channel !== "EMAIL") {
      return {
        state: "UNSUPPORTED",
        providerCode: "smtp",
        responseCode: "SMTP_EMAIL_ONLY",
      };
    }

    const context = this.host.executionContext.current();
    if (input.projectId !== context.projectId) {
      throw new Error("SMTP delivery project does not match App installation");
    }
    const scope = this.scope();
    const connection = await this.connections.findActiveSecret(scope);
    if (!connection) {
      throw Object.assign(new Error("No active SMTP connection is configured"), {
        code: "SMTP_ACTIVE_CONNECTION_REQUIRED",
        details: Object.freeze({
          kind: "CONFIGURATION",
          safeToRetry: false,
          acceptedByProvider: false,
        }),
      });
    }
    const policy = parseSmtpDeploymentPolicy(this.host.config);
    const receipt = await sendEmail(
      {
        host: connection.host,
        port: connection.port,
        security: connection.security,
        username: connection.username ?? undefined,
      },
      {
        username: connection.username ?? undefined,
        password: this.connections.resolvePassword(scope, connection),
      },
      input,
      policy,
    );
    return {
      ...receipt,
      providerCode: providerCode(connection.provider),
    };
  }

  private scope(): SmtpConnectionScope {
    const context = this.host.executionContext.current();
    return {
      installationId: context.installationId,
      organizationId: context.organizationId,
      projectId: context.projectId,
    };
  }
}

function providerCode(provider: string): string {
  switch (provider) {
    case "SENDGRID":
      return "sendgrid";
    case "MAILCHIMP_TRANSACTIONAL":
      return "mailchimp_transactional";
    case "GOOGLE_WORKSPACE":
      return "google_workspace";
    default:
      return "smtp";
  }
}
