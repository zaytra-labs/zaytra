import { SMTP_CONNECTION_GLOBAL_ID_TYPE } from "../../../globalId.js";
import {
  SMTP_PROVIDER_PRESETS,
  type SmtpConnectionRelayInput,
} from "../../../connections/index.js";
import { SmtpType } from "./SmtpType.js";

export class QueryResolver extends SmtpType<Record<string, never>> {
  smtpAppQuery() {
    return this.resolvers.smtpAppQuery({});
  }
}

export class SmtpAppQueryResolver extends SmtpType<Record<string, never>> {
  smtpProviderPresets() {
    return SMTP_PROVIDER_PRESETS;
  }

  smtpConfigurations(args: SmtpConnectionRelayInput) {
    return this.resolvers.smtpConfigurationConnection(args);
  }

  async smtpConfiguration(args: { id: string }) {
    let connectionId: string;
    try {
      connectionId = this.decodeId(args.id, SMTP_CONNECTION_GLOBAL_ID_TYPE);
    } catch {
      return null;
    }
    const connection = await this.$ctx.connections.findById(this.scope, connectionId);
    return connection ? this.resolvers.smtpConnection(connectionId) : null;
  }
}
