import type { APIRequestContext } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { CurrentDocument } from "../codegen/graphql.js";
import { expect } from "./api.js";
import { query } from "./database.js";
import { graphql, graphqlResponse } from "./graphql.js";
import type { membership } from "./membership.js";
import { platformOAuth } from "./platform-oauth.js";

type Endpoints = Parameters<typeof membership>[1];
type Group = Awaited<ReturnType<typeof membership>>;

export async function recipientAccount(request: APIRequestContext, endpoints: Endpoints) {
  const account = await platformOAuth(request, endpoints.iam);
  const { tokens } = await account.register();
  await query(
    endpoints.databases.business,
    "update iam.auth_user set email_verified=true where email=$1",
    [account.email],
  );
  const headers = (token: string) => ({ authorization: "Bearer " + token });
  const auth = headers(tokens.access_token);
  const { currentUser } = await graphql(request, endpoints.gateway, CurrentDocument, {}, auth);
  expect(currentUser?.email).toBe(account.email);
  return {
    email: account.email,
    password: account.password,
    user: currentUser!,
    auth,
    reauthenticate: async () => headers((await account.signIn()).tokens.access_token),
  };
}

export async function proposeTo(
  request: APIRequestContext,
  endpoints: Endpoints,
  group: Group,
  recipient: Awaited<ReturnType<typeof recipientAccount>>,
) {
  const { id, owner, invite } = group;
  await query(
    endpoints.databases.business,
    "update iam.auth_user set email_verified=true where email=$1",
    [owner.user.email],
  );
  await invite(recipient.email, "org", "admin");
  const response = (
    await graphqlResponse(
      request,
      endpoints.gateway,
      "mutation Propose($id:ID!,$recipient:ID!,$key:String!){proposeOwnership(organizationId:$id,recipientId:$recipient,commandKey:$key){proposalId userErrors{code field}}}",
      { id, recipient: recipient.user.id, key: randomUUID() },
      owner.headers,
    )
  ).response;
  const body = await response.json();
  expect(body.errors).toBeUndefined();
  expect(body.data.proposeOwnership.userErrors).toEqual([]);
  expect(body.data.proposeOwnership.proposalId).toBeTruthy();
  return body.data.proposeOwnership.proposalId as string;
}
