import type { DomainEvent } from "@zaytra/event-contracts";
import type { TransactionScript } from "../kernel/types.js";
import type { EventReference } from "../workflows/EventSnapshot.js";

// A repeatable immutable read: the reference hashes enforce the original snapshot on replay.
export const ReadDeliverySnapshotsScript: TransactionScript<
  readonly EventReference[],
  DomainEvent[]
> = (refs, { repository }) => repository.readDeliverySnapshots(refs);
