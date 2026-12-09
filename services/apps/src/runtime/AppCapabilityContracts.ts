import { Injectable } from "@nestjs/common";
import { AppCapabilityContractRegistry } from "@zaytra/app-sdk";
import {
  collectContributions,
  getServiceDeclarations,
  type ServiceDeclaration,
} from "@zaytra/service-config";

/**
 * Capability contracts published by their owners. Every runtime loads the declaration of every
 * configured service, so the contracts of owners running in other processes are known here too.
 */
@Injectable()
export class AppCapabilityContracts extends AppCapabilityContractRegistry {
  constructor() {
    super(collectAppCapabilityContracts(getServiceDeclarations()));
  }
}

export function collectAppCapabilityContracts(
  declarations: readonly ServiceDeclaration<string>[],
): unknown[] {
  return collectContributions("appCapabilities", declarations).flatMap(({ value }) => value);
}
