import type { ApplicationAuthConfigurationRecord } from "../repositories/models/application-auth.js";
import { ApplicationAuthConfigurationRepository } from "../repositories/ApplicationAuthConfigurationRepository.js";

export interface ApplicationAuthCacheInvalidator {
  invalidate(applicationId: string): Promise<void>;
}

/** Controlled revoke-and-rebuild and root encryption-key rotation operations. */
export class ApplicationAuthSecretRotationService {
  constructor(
    private readonly configurations: ApplicationAuthConfigurationRepository,
    private readonly cache: ApplicationAuthCacheInvalidator,
  ) {}

  async rotateRealmSecret(input: {
    applicationId: string;
    targetKeyVersion: number;
  }): Promise<ApplicationAuthConfigurationRecord> {
    const configuration = await this.configurations.rotateRealmSecret(
      input.applicationId,
      input.targetKeyVersion,
    );
    await this.cache.invalidate(input.applicationId);
    return configuration;
  }

  rotatePlatformSecret(targetKeyVersion: number) {
    return this.configurations.rotatePlatformSecret(targetKeyVersion);
  }

  reencryptStoredSecrets(input: {
    sourceVersion: number;
    targetVersion: number;
    batchSize?: number;
  }) {
    return this.configurations.reencryptStoredSecrets(
      input.sourceVersion,
      input.targetVersion,
      input.batchSize,
    );
  }
}
