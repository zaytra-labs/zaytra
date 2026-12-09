import "reflect-metadata";
import { jest } from "@jest/globals";
import { setServiceDeclarations } from "@zaytra/service-config";
import { getPolicyDeclarations, Policy } from "../Authorize.js";
import {
  contributions,
  PlatformEventHandler,
  EVENT_HANDLER_METADATA_KEY,
  resolveEventHandlerTypes,
  type EventHandlerMetadata,
} from "../EventHandler.js";

describe("Policy with data paths", () => {
  class Secured {
    readonly authProvider = {
      subject: "user-1",
      authorize: jest.fn(async () => true),
      authorizeProtectedResource: jest.fn(async () => true),
    };

    @Policy({ resource: "org.applications", action: "write", organizationPath: "context.org" })
    @Policy({ resource: "org.applications", action: "read", projectPath: "context.project" })
    async run(_input: { context: { org: string; project: string } }): Promise<string> {
      return "done";
    }
  }

  it("keeps the declarations in source order", () => {
    expect(getPolicyDeclarations(Secured.prototype, "run")).toEqual([
      { resource: "org.applications", action: "write", organizationPath: "context.org" },
      { resource: "org.applications", action: "read", projectPath: "context.project" },
    ]);
  });

  it("reads the organization and the project domain from the input", async () => {
    const secured = new Secured();
    await expect(secured.run({ context: { org: "org-1", project: "p-1" } })).resolves.toBe("done");
    expect(secured.authProvider.authorize).toHaveBeenCalledWith(
      expect.objectContaining({ action: "write", organizationId: "org-1" }),
    );
    expect(secured.authProvider.authorize).toHaveBeenCalledWith(
      expect.objectContaining({ action: "read", domain: "project:p-1" }),
    );
  });

  it("records a closure policy as null", () => {
    class Closure {
      @Policy({ resource: "org.applications", action: () => "read" } as never)
      async run(): Promise<void> {}
    }
    expect(getPolicyDeclarations(Closure.prototype, "run")).toEqual([null]);
  });
});

describe("event types from contributions", () => {
  class Handlers {
    @PlatformEventHandler(contributions("auditedEvents"))
    async strict(): Promise<void> {}

    @PlatformEventHandler(contributions("auditedEvents"), { emptyList: "skip" })
    async lenient(): Promise<void> {}
  }
  const metadata = (method: string) =>
    Reflect.getMetadata(
      EVENT_HANDLER_METADATA_KEY,
      Handlers.prototype,
      method,
    ) as EventHandlerMetadata;

  afterEach(() => setServiceDeclarations([]));

  it("resolves the list at registration, deduplicated and sorted", () => {
    setServiceDeclarations([
      {
        service: "a",
        roles: [],
        groups: [],
        workflows: [],
        queues: [],
        contributions: { auditedEvents: ["b.y", "a.x"] },
      },
      {
        service: "b",
        roles: [],
        groups: [],
        workflows: [],
        queues: [],
        contributions: { auditedEvents: ["a.x"] },
      },
    ] as never);
    expect(resolveEventHandlerTypes(metadata("strict"))).toEqual(["a.x", "b.y"]);
  });

  it("returns an empty list or skips the subscription when nothing is contributed", () => {
    expect(resolveEventHandlerTypes(metadata("strict"))).toEqual([]);
    expect(resolveEventHandlerTypes(metadata("lenient"))).toBeNull();
  });
});
