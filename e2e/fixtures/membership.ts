import type { APIRequestContext } from "@playwright/test";
import { graphql } from "./graphql.js";
import { query } from "./database.js";
import { session } from "./session.js";
import { expect } from "./api.js";
import {
  UpdateMembersDocument,
  RosterDocument,
  ProjectAssignmentsDocument,
  OrganizationMemberOperationAction as Action,
  type OrganizationUpdateInput,
  type RosterQueryVariables,
} from "../codegen/graphql.js";

interface MemberEndpoints {
  gateway: string;
  iam: string;
  databases: { business: string };
}

export async function memberSession(request: APIRequestContext, endpoints: MemberEndpoints) {
  const account = await session(request, endpoints);
  const updated = await query(
    endpoints.databases.business,
    `UPDATE iam.auth_user SET email_verified=true
     WHERE email=$1 AND realm_id=(SELECT id FROM iam.auth_realm WHERE kind='platform')
     RETURNING id`,
    [account.user.email],
  );
  expect(updated).toHaveLength(1);
  return account;
}

export async function membership(request: APIRequestContext, endpoints: MemberEndpoints) {
  const { gateway } = endpoints;
  const owner = await session(request, endpoints);
  const id = owner.organizationId;
  const update = async (
    operations: OrganizationUpdateInput,
    headers: Record<string, string> = owner.headers,
  ) =>
    (await graphql(request, gateway, UpdateMembersDocument, { id, operations }, headers))
      .organizationUpdate;
  const apply = async (operations: OrganizationUpdateInput) => {
    const result = await update(operations);
    expect(result.userErrors).toEqual([]);
    expect(result.operationResults.every((op) => op.errors.length === 0)).toBe(true);
    return result.operationResults;
  };
  const roster = async (args: Omit<RosterQueryVariables, "id"> = { first: 10 }) =>
    (await graphql(request, gateway, RosterDocument, { id, ...args }, owner.headers)).organization!;
  const project = async () =>
    (await graphql(request, gateway, ProjectAssignmentsDocument, {}, owner.headers)).currentProject!
      .membership;
  const invite = async (email: string, domain: string, role: string) =>
    (
      await apply({
        members: [{ action: Action.Invite, invite: { email, roles: [{ domain, role }] } }],
      })
    )[0]!;
  const revoke = async (userId: string, domain: string) =>
    (
      await apply({ members: [{ action: Action.RemoveAccess, removeAccess: { userId, domain } }] })
    )[0]!;
  return { owner, id, update, apply, roster, project, invite, revoke };
}
