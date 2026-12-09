import type { SmtpConnectionRelayInput } from "../../../connections/index.js";
import {
  BaseConnectionResolver,
  type ConnectionData,
} from "./connection/BaseConnectionResolver.js";

export class SmtpConfigurationConnectionResolver extends BaseConnectionResolver<SmtpConnectionRelayInput> {
  $preload(): Promise<ConnectionData> {
    return this.$ctx.repository.connection.getConnection(this.scope, this.$props);
  }

  protected createNodeResolver(connectionId: string) {
    return this.resolvers.smtpConnection(connectionId);
  }
}
