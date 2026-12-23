import { it, expect } from "@jest/globals";
import { LimitsService, type Snapshot } from "@zaytra/service-config";
import { deliverBatch } from "./deliverBatch.js";

const desired = (service: string, revision: number): Snapshot => ({
  service,
  scope: "organization",
  target: "org",
  revision,
  limits: {},
});
it("SC-dlv1 SC-dlv4 commits results in input order despite a reversed response and an offline owner", async () => {
  const installed = new Map<string, Snapshot>();
  let offline = true;
  let resume!: () => void;
  const delayed = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const arrival: string[] = [];
  const call = async (_name: string, s: Snapshot) => {
    if (s.service === "iam") {
      await delayed;
    }
    arrival.push(s.service);
    if (offline && s.service === "catalog") {
      resume();
      throw Error("offline");
    }
    const owner = new LimitsService(s.service);
    const result = owner.install(installed.get(s.service), s, s.scope, s.target);
    installed.set(s.service, result);
    return { installed: result, observations: [] };
  };
  const batch = (iam: number, catalog: number) =>
    deliverBatch({ call } as never, [desired("iam", iam), desired("catalog", catalog)]);
  const first = await batch(4, 2);
  expect(arrival).toEqual(["catalog", "iam"]);
  expect(first).toMatchObject([
    { reply: { installed: { service: "iam", revision: 4 } } },
    { error: "DELIVERY_UNAVAILABLE" },
  ]);
  expect(installed.has("catalog")).toBe(false);
  offline = false;
  const resumed = await batch(4, 5);
  expect(resumed).toMatchObject([
    { reply: { installed: { revision: 4 } } },
    { reply: { installed: { revision: 5 } } },
  ]);
  expect(installed.get("iam")!.revision).toBe(4);
  expect(installed.get("catalog")!.revision).toBe(5);
});
