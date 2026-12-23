import type { ApolloClient } from "@apollo/client";
import { describe, expect, it, vi } from "vitest";
import { parse } from "graphql";
import { getRefetchQueries } from "./refetch-queries";

const result = (name: string) => ({ projectUpdate: { project: { name } } });

describe("Project settings refetch", () => {
  const getObservableQueries = vi.fn(() => [
    { queryName: "GeneralSettings" },
    { queryName: "CurrentUser" },
  ]);
  const client = { getObservableQueries } as unknown as ApolloClient;

  it("does not refetch under the old project slug before navigation", () => {
    expect(getRefetchQueries(client, result("new-name"), "old-name")).toEqual([]);
  });

  it("keeps normal refetch for a display name change and unrelated mutations", () => {
    expect(getRefetchQueries(client, result("unchanged"), "unchanged")).toEqual([
      "GeneralSettings",
    ]);
    expect(getRefetchQueries(client, { projectCreate: {} }, "other")).toEqual(["GeneralSettings"]);
  });
});

describe("Root field metadata", () => {
  const client = {
    getObservableQueries: () => [
      {
        queryName: "Draft",
        options: { query: parse("query Draft { draft: notificationPreview { subject } }") },
      },
      { queryName: "User", options: { query: parse("{ me: currentUser { id } }") } },
      { queryName: "Settings" },
      { queryName: "Settings" },
    ],
  } as unknown as ApolloClient;

  it("uses the root field and never refetches preview drafts or the session", () => {
    const mutation = parse(
      "mutation AuthSignIn { authSignIn: fileDelete { userErrors { field } } }",
    );
    expect(getRefetchQueries(client, {}, "project", mutation)).toEqual(["Settings"]);
  });

  it("skips a stale slug for a renamed project returned through an alias", () => {
    const mutation = parse("mutation { updated: projectUpdate { project { name } } }");
    expect(
      getRefetchQueries(client, { updated: { project: { name: "new" } } }, "old", mutation),
    ).toEqual([]);
  });
});
