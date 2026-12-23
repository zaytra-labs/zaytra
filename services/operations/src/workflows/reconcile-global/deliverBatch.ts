import type { ServiceBroker } from "@zaytra/service-runtime";
import type { Snapshot } from "@zaytra/service-config";
import { type Installation, deliveryError } from "../../kernel/Delivery.js";
import type { DeliveryResult } from "./dto/index.js";

// The workflow checkpoints the entire batch before allocating further step IDs.
// Promise.all keeps input order even if the responses arrive in reverse order.
export async function deliverBatch(
  broker: Pick<ServiceBroker, "call">,
  batch: Snapshot[],
): Promise<DeliveryResult[]> {
  return Promise.all(
    batch.map(async (s): Promise<DeliveryResult> => {
      try {
        return { reply: await broker.call<Installation>(s.service + ".installPolicy", s) };
      } catch (error) {
        return { error: deliveryError(error, "DELIVERY_UNAVAILABLE") };
      }
    }),
  );
}
