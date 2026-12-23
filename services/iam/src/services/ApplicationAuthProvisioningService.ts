import {
  ApplicationAuthConfigurationRepository,
  type ProvisionApplicationInput,
  type ProvisionedApplication,
} from "../repositories/ApplicationAuthConfigurationRepository.js";

/** Trusted domain boundary for atomic application realm provisioning. */
export class ApplicationAuthProvisioningService {
  constructor(private readonly configurations: ApplicationAuthConfigurationRepository) {}

  provision(input: ProvisionApplicationInput): Promise<ProvisionedApplication> {
    return this.configurations.provisionApplication(input);
  }
}
