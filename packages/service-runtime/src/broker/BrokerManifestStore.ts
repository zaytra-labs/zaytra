import type { ActionMetadata } from "./ActionRegistry.js";
import type { BrokerManifest } from "./BrokerRuntimeTypes.js";
import { BrokerTransportError } from "./BrokerRuntimeTypes.js";

export class BrokerManifestStore {
  private readonly remote = new Map<string, BrokerManifest>();

  replace(runtimeName: string, manifest: BrokerManifest): void {
    this.remote.set(runtimeName, Object.freeze(manifest));
  }

  getAction(runtimeName: string, action: string): ActionMetadata | undefined {
    return this.requireManifest(runtimeName).actions[action];
  }

  hasAction(runtimeName: string, action: string): boolean {
    return Object.hasOwn(this.requireManifest(runtimeName).actions, action);
  }

  hasWorkflow(runtimeName: string, workflow: string): boolean {
    return this.requireManifest(runtimeName).workflows.includes(workflow);
  }

  private requireManifest(runtimeName: string): BrokerManifest {
    const manifest = this.remote.get(runtimeName);
    if (!manifest) {
      throw new BrokerTransportError(
        `Broker manifest for runtime "${runtimeName}" is unavailable`,
        {
          code: "BROKER_MANIFEST_UNAVAILABLE",
          outcome: "not-applied",
        },
      );
    }
    return manifest;
  }
}
