import assert from "node:assert/strict";
import { it } from "node:test";
import { validateServiceDeclarations, type ServiceDeclaration } from "./declaration.js";
import type { Config } from "./schema.js";

const declaration = (
  service: string,
  contributions: ServiceDeclaration<string>["contributions"] = {},
): ServiceDeclaration<string> => ({
  service,
  roles: ["api", "worker"],
  groups: [],
  workflows: [],
  queues: [],
  contributions,
});
const validate = (...declarations: ServiceDeclaration<string>[]) =>
  validateServiceDeclarations({ services: {}, runtimes: {} } as unknown as Config, declarations);

it("SC-t9k3: only the owner of an internal event may list it in its contributions", () => {
  const triggeredBy = (triggerEventType: string) =>
    declaration("tickets", {
      notificationDefinitions: [
        {
          key: "tickets.changed",
          title: "Changed",
          audience: "STAFF",
          optional: true,
          triggerEventType,
          variables: [],
          templates: [],
        },
      ],
    });
  const refusal = /^Error: Service tickets cannot depend on internal event roleCreated of iam$/;
  assert.throws(() => validate(triggeredBy("roleCreated")), refusal);
  assert.throws(
    () =>
      validate(declaration("tickets", { auditedEvents: ["roleCreated"] }), declaration("audit")),
    refusal,
  );
  assert.doesNotThrow(() => validate(triggeredBy("projectUpdated")));
  assert.doesNotThrow(() =>
    validate(
      declaration("iam", {
        auditContracts: [
          {
            eventType: "roleCreated",
            scope: "ORGANIZATION",
            commands: ["roleCreate"],
            targets: ["Role"],
            visiblePaths: [],
          },
        ],
      }),
      declaration("audit"),
    ),
  );
});

it("SC-f3x8: two owners of one queue are refused by name", () => {
  const owner = (service: string): ServiceDeclaration<string> => ({
    ...declaration(service),
    groups: ["jobs"],
    queues: [{ name: "shared_jobs", group: "jobs", workerConcurrency: 1 }],
  });
  assert.throws(
    () => validate(owner("tickets"), owner("search")),
    /^Error: Duplicate queue ownership: shared_jobs \(tickets, search\)$/,
  );
  assert.doesNotThrow(() => validate(owner("tickets")));
});
