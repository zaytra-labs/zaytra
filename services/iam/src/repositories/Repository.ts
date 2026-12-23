import { CommandResults } from "@zaytra/service-runtime";
import { MembershipRepository } from "./organization/MembershipRepository.js";
import { RoleRepository } from "./organization/RoleRepository.js";
import { ProjectRepository } from "./project/ProjectRepository.js";
import { type TransactionManager, type DrizzleDataSource } from "@zaytra/service-runtime";
import { UserRepository, type User } from "./user/UserRepository.js";
import { OrganizationUpdateResultRepository } from "./organization/OrganizationUpdateResultRepository.js";
import { OrganizationRepository } from "./organization/OrganizationRepository.js";
import { ApplicationUserRepositoryFactory } from "./application-user/ApplicationUserRepository.js";
import { AuthSessionRepositoryFactory } from "./auth-session/AuthSessionRepository.js";
import { ApplicationAuthConfigurationRepository } from "./ApplicationAuthConfigurationRepository.js";
import { ApplicationAuthorizationContextRepository } from "./ApplicationAuthorizationContextRepository.js";
import { ApplicationOAuthClientRepository } from "./ApplicationOAuthClientRepository.js";
import { ApplicationTokenValidationRepository } from "./ApplicationTokenValidationRepository.js";
import { ApplicationRepository } from "./ApplicationRepository.js";
import { ApplicationAuthAdminQueryRepository } from "./ApplicationAuthAdminQueryRepository.js";
import { ApplicationAuthAdminMutationRepository } from "./ApplicationAuthAdminMutationRepository.js";
import { ServiceLinkedResourceRepository } from "./ServiceLinkedResourceRepository.js";

import { iamTransactions, type Database } from "../infrastructure/db/database.js";
import { AuthorizationStateReader } from "./authorization/AuthorizationStateReader.js";
import type { ApplicationAuthKeyring } from "../services/ApplicationAuthKeyring.js";
import type { ApplicationAuthLiveStateInvalidationBus } from "../events/application-auth/index.js";

// Re-export User type
export type { User };

export interface RepositoryConfig {
  db: Database;
  dbosDataSource: DrizzleDataSource<Database>;
  databaseUrl: string;
  applicationAuthKeyring: ApplicationAuthKeyring;
  applicationAuthLiveStateInvalidation: ApplicationAuthLiveStateInvalidationBus;
}

/**
 * Repository aggregator for IAM service.
 * Manages access to user, organization, and authorization repositories.
 */
export class Repository {
  public readonly user: UserRepository;
  public readonly applicationUser: ApplicationUserRepositoryFactory;
  public readonly authSession: AuthSessionRepositoryFactory;
  public readonly project: ProjectRepository;
  public readonly commandResults: CommandResults;
  public readonly organizationUpdateResult: OrganizationUpdateResultRepository;
  public readonly organization: OrganizationRepository;
  public readonly application: ApplicationRepository;
  public readonly applicationAuthAdminQuery: ApplicationAuthAdminQueryRepository;
  public readonly applicationAuthAdminMutation: ApplicationAuthAdminMutationRepository;
  public readonly applicationAuthConfiguration: ApplicationAuthConfigurationRepository;
  public readonly applicationAuthorizationContext: ApplicationAuthorizationContextRepository;
  public readonly applicationOAuthClient: ApplicationOAuthClientRepository;
  public readonly applicationTokenValidation: ApplicationTokenValidationRepository;
  public readonly serviceLinkedResource: ServiceLinkedResourceRepository;
  public readonly authorization: AuthorizationStateReader;
  public readonly txManager: TransactionManager<Database>;
  public readonly dbosDataSource: DrizzleDataSource<Database>;

  readonly membership: MembershipRepository;
  readonly role: RoleRepository;

  private constructor(config: RepositoryConfig) {
    const { db, applicationAuthKeyring, applicationAuthLiveStateInvalidation, dbosDataSource } =
      config;
    const tx = iamTransactions(db);
    this.txManager = tx;
    this.dbosDataSource = dbosDataSource;
    this.commandResults = new CommandResults("iam", tx);

    this.authSession = new AuthSessionRepositoryFactory(db, tx);
    this.user = new UserRepository(db, tx);
    this.organization = new OrganizationRepository(db, tx);
    this.organizationUpdateResult = new OrganizationUpdateResultRepository(db, tx);
    this.membership = new MembershipRepository(db, tx);
    this.project = new ProjectRepository(db, tx);
    this.role = new RoleRepository(db, tx, this.membership);
    this.authorization = new AuthorizationStateReader(db, tx);

    this.application = new ApplicationRepository(db, tx);
    this.applicationUser = new ApplicationUserRepositoryFactory(
      db,
      tx,
      applicationAuthLiveStateInvalidation,
    );
    this.applicationAuthAdminQuery = new ApplicationAuthAdminQueryRepository(
      db,
      tx,
      applicationAuthKeyring,
    );
    this.applicationAuthAdminMutation = new ApplicationAuthAdminMutationRepository(
      db,
      tx,
      applicationAuthKeyring,
    );
    this.applicationAuthConfiguration = new ApplicationAuthConfigurationRepository(
      db,
      tx,
      applicationAuthKeyring,
      applicationAuthLiveStateInvalidation,
    );
    this.applicationAuthorizationContext = new ApplicationAuthorizationContextRepository(db, tx);
    this.applicationOAuthClient = new ApplicationOAuthClientRepository(db, tx);
    this.applicationTokenValidation = new ApplicationTokenValidationRepository(db, tx);
    this.serviceLinkedResource = new ServiceLinkedResourceRepository(db, tx);
  }

  static async create(config: RepositoryConfig): Promise<Repository> {
    return new Repository(config);
  }
}
