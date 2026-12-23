import { registerAppReadiness, readyAppConfiguration } from "@zaytra/app-sdk";
import { testTwilioManifest } from "../app.manifest.js";
import { createHash } from "node:crypto";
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
  SmsDeliveryInput,
} from "@zaytra/broker-contracts";

export interface TestTwilioMessage {
  readonly projectId: string;
  readonly to: string;
  readonly text: string;
  readonly deliveryId: string;
  readonly receivedAt: string;
}

export interface TestTwilioCapabilitiesRequest {
  readonly includeMessages?: boolean;
  readonly to?: string;
}

export interface TestTwilioCapabilities {
  readonly channels: readonly ["SMS"];
  readonly messages?: readonly TestTwilioMessage[];
}

export class TestTwilioApp implements ZaytraApp {
  private readonly outbox: TestTwilioMessage[] = [];

  constructor(private readonly host: AppHostContext) {}

  register(): void {
    registerAppReadiness(this.host, testTwilioManifest, () =>
      readyAppConfiguration(this.host.executionContext.current().appVersion),
    );
    this.host.broker.registerWorkflow("install", {
      run: (input) => ({ status: "installed", version: (input as AppInstallInput).version }),
    });
    this.host.broker.registerWorkflow("update", {
      run: (input) => ({ status: "updated", version: (input as AppUpdateInput).targetVersion }),
    });
    this.host.broker.registerWorkflow("uninstall", {
      run: (input) => {
        this.outbox.length = 0;
        return { status: "uninstalled", version: (input as AppUninstallInput).version };
      },
    });
    this.host.broker.register("suspend", () => ({ status: "suspended" }));
    this.host.broker.register("resume", () => ({ status: "active" }));
    this.host.broker.register("health", () => this.health());
    this.host.broker.register<TestTwilioCapabilitiesRequest | undefined, TestTwilioCapabilities>(
      "getCapabilities",
      (input) => {
        const projectId = this.host.executionContext.current().projectId;
        return {
          channels: ["SMS"] as const,
          ...(input?.includeMessages
            ? {
                messages: this.messages().filter(
                  (message) =>
                    message.projectId === projectId && (!input.to || message.to === input.to),
                ),
              }
            : {}),
        };
      },
    );
    this.host.broker.register<NotificationDeliveryInput, NotificationDeliveryReceipt>(
      "deliver",
      (input) => this.deliver(input),
    );
  }

  start(): void {}

  stop(): void {
    this.outbox.length = 0;
  }

  async health(): Promise<AppRuntimeHealth> {
    return { status: "healthy" };
  }

  messages(): readonly TestTwilioMessage[] {
    return [...this.outbox];
  }

  private deliver(input: NotificationDeliveryInput | undefined): NotificationDeliveryReceipt {
    if (!input || input.channel !== "SMS") {
      return {
        state: "UNSUPPORTED",
        providerCode: "test-twilio",
        responseCode: "TEST_TWILIO_SMS_ONLY",
      };
    }
    const context = this.host.executionContext.current();
    if (input.projectId !== context.projectId) {
      throw new Error("Twilio Test delivery project does not match App installation");
    }
    this.capture(input);
    const providerMessageId = `SM${createHash("sha256")
      .update(input.deliveryId)
      .digest("hex")
      .slice(0, 32)}`;
    const deliveredAt = new Date().toISOString();
    return {
      state: "DELIVERED",
      providerCode: "test-twilio",
      providerMessageId,
      acceptedAt: deliveredAt,
      deliveredAt,
      responseCode: "TEST_DELIVERED",
    };
  }

  private capture(input: SmsDeliveryInput): void {
    let text = input.text;
    if (input.metadata.protectedContent) {
      // Report successful substitution without retaining the code in the outbox.
      text = /^\d{6} is your sign-in code for [^\r\n]+\.$/u.test(text)
        ? "[code delivered]"
        : "[protected]";
    }
    this.outbox.push({
      projectId: input.projectId,
      to: input.to,
      text,
      deliveryId: input.deliveryId,
      receivedAt: new Date().toISOString(),
    });
  }
}
