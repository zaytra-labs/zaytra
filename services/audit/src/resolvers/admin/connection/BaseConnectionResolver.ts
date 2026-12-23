import { InvalidCursorError, QueryBuilderError } from "@zaytra/drizzle-query";
import { GraphQLError } from "graphql";
import type { PageInfo } from "@zaytra/drizzle-query";
import { AuditType } from "../AuditType.js";

export interface EdgeData {
  cursor: string;
  nodeId: string;
}

export interface ConnectionData {
  edges: EdgeData[];
  pageInfo: PageInfo;
  totalCount: number;
}

export abstract class BaseConnectionResolver<TArgs = unknown> extends AuditType<
  TArgs,
  ConnectionData
> {
  protected abstract loadPage(): Promise<ConnectionData>;

  async $preload(): Promise<ConnectionData> {
    try {
      return await this.loadPage();
    } catch (error) {
      if (error instanceof InvalidCursorError || error instanceof QueryBuilderError) {
        throw new GraphQLError(error.message, { extensions: { code: "BAD_USER_INPUT" } });
      }
      throw error;
    }
  }

  protected abstract createNodeResolver(nodeId: string): unknown | Promise<unknown>;

  async edges() {
    const edgesData = await this.$get("edges");
    return Promise.all(
      (edgesData ?? []).map(async (edge) => ({
        cursor: edge.cursor,
        node: await this.createNodeResolver(edge.nodeId),
      })),
    );
  }

  async pageInfo() {
    return this.$get("pageInfo");
  }

  async totalCount(): Promise<number> {
    return (await this.$get("totalCount")) ?? 0;
  }
}
