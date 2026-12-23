import type { DomainEvent } from "@zaytra/event-contracts";
import type { TransactionScript } from "../kernel/types.js";

export const PersistEventScript: TransactionScript<
  { event: DomainEvent; facts?: DomainEvent[] },
  { eventId: string; timestamp: string; eventSequence: number }
> = async ({ event, facts }, { repository }) => {
  return repository.persistPendingEvent(event, facts);
};
