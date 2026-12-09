import type { AdminExtensionSlot, AdminSlotName } from "zaytra/admin";

export interface RegisteredSlotContribution {
  owner: string;
  extensionKey: string;
  descriptor: AdminExtensionSlot;
}

class SlotRegistry {
  private contributions: RegisteredSlotContribution[] = [];
  private listeners = new Set<() => void>();
  private revision = 0;

  replace(contributions: readonly RegisteredSlotContribution[]): void {
    this.contributions = contributions.toSorted(
      (left, right) =>
        left.descriptor.order - right.descriptor.order ||
        left.extensionKey.localeCompare(right.extensionKey) ||
        left.descriptor.id.localeCompare(right.descriptor.id),
    );
    this.revision += 1;
    this.listeners.forEach((listener) => listener());
  }

  forSlot(slot: AdminSlotName | string, providerCode?: string): RegisteredSlotContribution[] {
    return this.contributions.filter(
      (contribution) =>
        contribution.descriptor.slot === slot &&
        (providerCode === undefined ||
          contribution.descriptor.providerCodes.includes(providerCode)),
    );
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getSnapshot = (): number => this.revision;
}

export const slotRegistry = new SlotRegistry();
