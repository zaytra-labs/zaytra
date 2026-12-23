import { InvalidCursorError, QueryBuilderError } from "@zaytra/drizzle-query";
import { GraphQLError } from "graphql";
import type { OrganizationRelayInput } from "../../repositories/organization/OrganizationRepository.js";
import {
  BaseConnectionResolver,
  type ConnectionData,
} from "./connection/BaseConnectionResolver.js";

export type OrganizationConnectionResolverInput = OrganizationRelayInput;

/**
 * OrganizationConnection - resolves paginated organization list
 * Uses cursor-based pagination with Relay-style Connection spec
 */
export class OrganizationConnectionResolver extends BaseConnectionResolver<OrganizationRelayInput> {
  async $preload(): Promise<ConnectionData> {
    try {
      return await this.$ctx.kernel.repository.organization.getConnection(this.$props);
    } catch (error) {
      if (error instanceof InvalidCursorError || error instanceof QueryBuilderError) {
        throw new GraphQLError(error.message, { extensions: { code: "BAD_USER_INPUT" } });
      }
      throw error;
    }
  }

  protected createNodeResolver(nodeId: string) {
    return this.resolvers.organization(nodeId);
  }
}
