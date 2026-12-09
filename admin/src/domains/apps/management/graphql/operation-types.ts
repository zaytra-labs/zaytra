import type {
  ApiAppDefinition,
  ApiAppInstallationCreateInput,
  ApiAppInstallationUpdateInput,
  ApiAppInstallation,
  ApiAppLifecycleOperation,
  ApiAppWhereInput,
  ApiGenericUserError,
} from "@/graphql/types";

export type ManagementAppListItem = Pick<
  ApiAppDefinition,
  | "code"
  | "displayName"
  | "description"
  | "icon"
  | "version"
  | "runtimeStatus"
  | "runtimeHealth"
  | "installed"
  | "permissions"
  | "capabilities"
  | "graphql"
> & {
  installation:
    | (Pick<
        ApiAppInstallation,
        | "id"
        | "status"
        | "installedVersion"
        | "targetVersion"
        | "healthStatus"
        | "readiness"
        | "installedAt"
        | "suspendedAt"
        | "updatedAt"
        | "lastError"
      > & {
        lifecycleOperations: {
          totalCount: number;
          edges: Array<{
            node: Pick<
              ApiAppLifecycleOperation,
              | "id"
              | "type"
              | "status"
              | "targetVersion"
              | "actorType"
              | "startedAt"
              | "completedAt"
              | "createdAt"
              | "error"
            >;
          }>;
        };
      })
    | null;
};

export interface AppsManagementQueryData {
  appsQuery: {
    apps: {
      edges: Array<{
        node: ManagementAppListItem;
      }>;
    };
  };
}

export interface AppsManagementQueryVariables {
  where?: ApiAppWhereInput;
}

export interface AppInstallMutationData {
  appsMutation: {
    appInstallationCreate: {
      appInstallation: Pick<
        ApiAppInstallation,
        "id" | "appCode" | "status" | "installedVersion" | "healthStatus"
      > | null;
      operation: Pick<ApiAppLifecycleOperation, "id" | "type" | "status"> | null;
      userErrors: ApiGenericUserError[];
    };
  };
}

export interface AppInstallMutationVariables {
  input: ApiAppInstallationCreateInput;
}

export interface AppLifecycleActionMutationData {
  appsMutation: {
    appInstallationUpdate?: AppLifecycleMutationPayload;
    appInstallationDelete?: AppInstallationDeleteMutationPayload;
  };
}

export interface AppLifecycleActionMutationVariables {
  appInstallationId: string;
  operations?: ApiAppInstallationUpdateInput;
}

export interface AppLifecycleMutationPayload {
  appInstallation: Pick<
    ApiAppInstallation,
    "id" | "status" | "installedVersion" | "healthStatus"
  > | null;
  operation: Pick<ApiAppLifecycleOperation, "id" | "type" | "status"> | null;
  userErrors: ApiGenericUserError[];
}

export interface AppInstallationDeleteMutationPayload {
  deletedAppInstallationId: string | null;
  operation: Pick<ApiAppLifecycleOperation, "id" | "type" | "status"> | null;
  userErrors: ApiGenericUserError[];
}
