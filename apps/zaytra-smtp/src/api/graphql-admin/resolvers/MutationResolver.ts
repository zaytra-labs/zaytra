import { SMTP_CONNECTION_GLOBAL_ID_TYPE } from "../../../globalId.js";
import type {
  SmtpConnectionInput,
  SmtpConnectionProvider,
  SmtpConnectionRecord,
} from "../../../connections/index.js";
import { SmtpType } from "./SmtpType.js";

type GraphqlConnectionInput = {
  readonly displayName: string;
  readonly provider: SmtpConnectionProvider;
  readonly host: string;
  readonly port: number;
  readonly security: "NONE" | "STARTTLS" | "TLS";
  readonly username?: string | null;
  readonly password?: string | null;
};

type GraphqlConnectionFieldsInput = {
  readonly displayName?: string | null;
  readonly provider?: SmtpConnectionProvider | null;
  readonly host?: string | null;
  readonly port?: number | null;
  readonly security?: "NONE" | "STARTTLS" | "TLS" | null;
  readonly username?: string | null;
  readonly password?: string | null;
};

type UserError = {
  readonly code: string;
  readonly message: string;
  readonly field: readonly string[] | null;
};

type OperationResult = {
  readonly type: "FIELDS" | "LIFECYCLE";
  readonly applied: boolean;
  readonly entityId: string | null;
  readonly errors: readonly UserError[];
};

type UpdateOperations = {
  readonly fields?: GraphqlConnectionFieldsInput | null;
  readonly lifecycle?: { readonly action: "ACTIVATE" } | null;
};

export class MutationResolver extends SmtpType<Record<string, never>> {
  smtpAppMutation() {
    return this.resolvers.smtpAppMutation({});
  }
}

export class SmtpAppMutationResolver extends SmtpType<Record<string, never>> {
  smtpConfigurationCreate(args: { input: GraphqlConnectionInput }) {
    return this.connectionPayload(() =>
      this.$ctx.connections.create(this.scope, mapInput(args.input), this.$ctx.app.actor?.id),
    );
  }

  async smtpConfigurationUpdate(args: {
    readonly smtpConfigurationId: string;
    readonly operations: UpdateOperations;
  }) {
    let connectionId: string;
    try {
      connectionId = this.connectionId(args.smtpConfigurationId);
    } catch (error) {
      return this.failedUpdatePayload(args.operations, error);
    }

    const operationResults: OperationResult[] = [];
    let connection: SmtpConnectionRecord | null = null;

    if (args.operations.fields) {
      try {
        const current = await this.requireConnection(connectionId);
        connection = await this.$ctx.connections.update(
          this.scope,
          connectionId,
          mergeInput(current, args.operations.fields),
        );
        operationResults.push(this.appliedOperation("FIELDS", connectionId));
      } catch (error) {
        operationResults.push(this.failedOperation("FIELDS", error, ["operations", "fields"]));
      }
    }

    if (args.operations.lifecycle) {
      try {
        connection = await this.$ctx.connections.activate(this.scope, connectionId);
        operationResults.push(this.appliedOperation("LIFECYCLE", connectionId));
      } catch (error) {
        operationResults.push(
          this.failedOperation("LIFECYCLE", error, ["operations", "lifecycle"]),
        );
      }
    }

    if (!connection) {
      connection = await this.$ctx.connections.findById(this.scope, connectionId);
    }
    const userErrors = operationResults.flatMap((result) => result.errors);
    return {
      smtpConfiguration: connection ? this.resolvers.smtpConnection(connection.id) : null,
      operationResults,
      userErrors,
    };
  }

  async smtpConfigurationDelete(args: { readonly smtpConfigurationId: string }) {
    try {
      const connectionId = this.connectionId(args.smtpConfigurationId);
      const connection = await this.$ctx.connections.disconnect(this.scope, connectionId);
      return {
        deletedSmtpConfigurationId: this.configurationId(connection.id),
        userErrors: [],
      };
    } catch (error) {
      return {
        deletedSmtpConfigurationId: null,
        userErrors: [toUserError(error, ["smtpConfigurationId"])],
      };
    }
  }

  private async connectionPayload(operation: () => Promise<{ readonly id: string }>) {
    try {
      const connection = await operation();
      return {
        smtpConfiguration: this.resolvers.smtpConnection(connection.id),
        userErrors: [],
      };
    } catch (error) {
      return {
        smtpConfiguration: null,
        userErrors: [toUserError(error, null)],
      };
    }
  }

  private failedUpdatePayload(operations: UpdateOperations, error: unknown) {
    const operationResults = [
      ...(operations.fields
        ? [this.failedOperation("FIELDS", error, ["smtpConfigurationId"])]
        : []),
      ...(operations.lifecycle
        ? [this.failedOperation("LIFECYCLE", error, ["smtpConfigurationId"])]
        : []),
    ];
    const userErrors = operationResults.length
      ? operationResults.flatMap((result) => result.errors)
      : [toUserError(error, ["smtpConfigurationId"])];
    return {
      smtpConfiguration: null,
      operationResults,
      userErrors,
    };
  }

  private appliedOperation(type: OperationResult["type"], connectionId: string): OperationResult {
    return {
      type,
      applied: true,
      entityId: this.configurationId(connectionId),
      errors: [],
    };
  }

  private failedOperation(
    type: OperationResult["type"],
    error: unknown,
    field: readonly string[],
  ): OperationResult {
    return {
      type,
      applied: false,
      entityId: null,
      errors: [toUserError(error, field)],
    };
  }

  private async requireConnection(connectionId: string): Promise<SmtpConnectionRecord> {
    const connection = await this.$ctx.connections.findById(this.scope, connectionId);
    if (!connection) {
      throw new Error("SMTP_CONNECTION_NOT_FOUND");
    }
    return connection;
  }

  private configurationId(connectionId: string): string {
    return this.encodeId(connectionId, SMTP_CONNECTION_GLOBAL_ID_TYPE);
  }

  private connectionId(value: string): string {
    return this.decodeId(value, SMTP_CONNECTION_GLOBAL_ID_TYPE);
  }
}

function mapInput(input: GraphqlConnectionInput): SmtpConnectionInput {
  return {
    displayName: input.displayName,
    provider: input.provider,
    host: input.host,
    port: input.port,
    security: input.security,
    username: input.username,
    ...(hasOwn(input, "password") ? { password: input.password } : {}),
  };
}

function mergeInput(
  current: SmtpConnectionRecord,
  fields: GraphqlConnectionFieldsInput,
): SmtpConnectionInput {
  return {
    displayName: fields.displayName ?? current.displayName,
    provider: fields.provider ?? current.provider,
    host: fields.host ?? current.host,
    port: fields.port ?? current.port,
    security: fields.security ?? current.security,
    username: hasOwn(fields, "username") ? fields.username : current.username,
    ...(hasOwn(fields, "password") ? { password: fields.password } : {}),
  };
}

function hasOwn(value: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function toUserError(error: unknown, field: readonly string[] | null): UserError {
  const code = errorCode(error);
  return {
    code,
    message: userMessage(code),
    field,
  };
}

function errorCode(error: unknown): string {
  return error && typeof error === "object" && "code" in error && typeof error.code === "string"
    ? error.code
    : error instanceof Error
      ? error.message
      : "SMTP_CONNECTION_OPERATION_FAILED";
}

function userMessage(code: string): string {
  switch (code) {
    case "SMTP_CONNECTION_NOT_FOUND":
      return "SMTP connection was not found";
    case "SMTP_CONNECTION_INVALID_STATE":
      return "Disconnected SMTP connection cannot be changed";
    case "SMTP_CONNECTION_DISPLAY_NAME_INVALID":
      return "Display name is required and must not exceed 255 characters";
    case "SMTP_CONNECTION_PASSWORD_REQUIRED":
      return "A password or API key is required when a username is configured";
    case "SMTP_CONNECTION_USERNAME_REQUIRED":
      return "A username is required for this email provider";
    case "SMTP_PASSWORD_INVALID":
      return "Password or API key must contain between 1 and 4096 characters";
    case "SMTP_CONFIGURATION_INVALID":
      return "SMTP host, port, security, or username is invalid";
    default:
      return "The SMTP connection operation could not be completed";
  }
}
