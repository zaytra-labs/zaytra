import { jest } from "@jest/globals";
import { setServiceDeclarations, type ServiceDeclaration } from "@zaytra/service-config";
import type { ServiceBroker } from "@zaytra/service-runtime";
import type { NotificationIngressService } from "../NotificationIngressService.js";

const template = (channel: "EMAIL" | "SMS") => ({
  channel,
  locale: "en",
  subject: channel === "EMAIL" ? "Hello {{project.displayName}}" : undefined,
  body: "Hello {{project.displayName}}",
});

const declaration = (
  service: string,
  definitions: readonly { key: string; triggerEventType?: string }[],
): ServiceDeclaration => ({
  service,
  roles: ["api"],
  groups: [],
  workflows: [],
  queues: [],
  contributions: {
    notificationDefinitions: definitions.map((definition) => ({
      ...definition,
      title: definition.key,
      audience: "USER",
      optional: false,
      variables: [],
      templates: [template("EMAIL"), template("SMS")],
    })),
  },
});

describe("Notification event subscriptions", () => {
  it("SC-n6q1 SC-n5r2 registers exactly the trigger types of contributed definitions", async () => {
    setServiceDeclarations([
      declaration("alpha", [
        { key: "alpha.entity.created", triggerEventType: "alphaEntityCreated" },
        { key: "alpha.entity.code" },
      ]),
      declaration("beta", [
        { key: "beta.report.ready", triggerEventType: "betaReportReady" },
        { key: "beta.report.shared", triggerEventType: "alphaEntityCreated" },
      ]),
    ]);
    const { NotificationEventHandlers } = await import("../NotificationEventHandlers.js");
    const register = jest.fn();
    const handlers = new NotificationEventHandlers(
      { register, serviceName: "notifications" } as unknown as ServiceBroker,
      {} as NotificationIngressService,
    );

    handlers.onModuleInit();

    const registered = register.mock.calls.map(([action]) => action as string);
    expect(new Set(registered)).toEqual(
      new Set(["notifications.alphaEntityCreated", "notifications.betaReportReady"]),
    );
    expect(registered).toHaveLength(2);
    expect(registered.some((action) => action.endsWith("*") || action.endsWith(":batch"))).toBe(
      false,
    );
  });
});
