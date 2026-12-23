import { encodeGlobalIdByType } from "@zaytra/graphql-global-id";
import type { MembershipRepository } from "../../repositories/organization/MembershipRepository.js";
import { IAMType } from "./IAMType.js";

type Page = Awaited<ReturnType<MembershipRepository["roster"]>>;
type Edge = Page["edges"][number];

export class OrganizationMemberConnectionResolver extends IAMType<Page> {
  edges() {
    return Promise.all(
      this.$props.edges.map((edge) => this.resolvers.organizationMemberEdge(edge)),
    );
  }
  pageInfo() {
    return this.$props.pageInfo;
  }
  totalCount() {
    return this.$props.totalCount;
  }
}
export class OrganizationMemberEdgeResolver extends IAMType<Edge> {
  cursor() {
    return this.$props.cursor;
  }
  node() {
    return this.resolvers.organizationMember(this.$props.node);
  }
}
export class OrganizationMemberResolver extends IAMType<Edge["node"]> {
  id() {
    return encodeGlobalIdByType(this.$props.id, "OrganizationMember");
  }
  user() {
    return this.resolvers.user(this.$props.userId);
  }
  isOwner() {
    return this.$props.isOwner;
  }
}
