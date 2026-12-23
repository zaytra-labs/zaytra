import type {
  ApiGenericUserError,
  ApiSmtpConfiguration,
  ApiSmtpConfigurationCreateInput,
  ApiSmtpConfigurationUpdateInput,
  ApiSmtpProviderPreset,
} from "@/graphql/types";

export type SmtpConnection = Pick<
  ApiSmtpConfiguration,
  | "id"
  | "displayName"
  | "provider"
  | "status"
  | "host"
  | "port"
  | "security"
  | "username"
  | "hasPassword"
  | "createdAt"
  | "updatedAt"
>;

export type SmtpProviderPreset = Pick<
  ApiSmtpProviderPreset,
  "provider" | "label" | "host" | "port" | "security" | "username"
>;

export interface SmtpConnectionsQueryData {
  smtpConfigurations: {
    edges: Array<{ node: SmtpConnection }>;
  };
  smtpProviderPresets: SmtpProviderPreset[];
}

export type SmtpConnectionsQueryVariables = Record<string, never>;

export interface SmtpConnectionQueryData {
  smtpConfiguration: SmtpConnection | null;
  smtpProviderPresets: SmtpProviderPreset[];
}

export interface SmtpConnectionQueryVariables {
  id: string;
}

interface SmtpConnectionPayload {
  smtpConfiguration: SmtpConnection | null;
  userErrors: ApiGenericUserError[];
}

export interface SmtpConnectionCreateMutationData {
  smtpConfigurationCreate: SmtpConnectionPayload;
}

export interface SmtpConnectionCreateMutationVariables {
  input: ApiSmtpConfigurationCreateInput;
}

export interface SmtpConnectionUpdateMutationData {
  smtpConfigurationUpdate: SmtpConnectionPayload;
}

export interface SmtpConnectionUpdateMutationVariables {
  smtpConfigurationId: string;
  operations: ApiSmtpConfigurationUpdateInput;
}

export interface SmtpConnectionActionMutationData {
  smtpConfigurationUpdate?: SmtpConnectionPayload;
  smtpConfigurationDelete?: {
    deletedSmtpConfigurationId: string | null;
    userErrors: ApiGenericUserError[];
  };
}

export interface SmtpConnectionActionMutationVariables {
  smtpConfigurationId: string;
  operations?: ApiSmtpConfigurationUpdateInput;
}
