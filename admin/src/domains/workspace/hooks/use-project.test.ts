import { gql } from "@apollo/client";
import { describe, expect, it } from "vitest";
import { makeClient } from "@/graphql/apollo-client";
import { CURRENT_PROJECT_FRAGMENT } from "../graphql/fragments";

const CURRENT_PROJECT_TEST_QUERY = gql`
  query CurrentProjectCacheTest {
    currentProject {
      id
      name
      displayName
      status
      createdAt
      updatedAt
      membership {
        domain
      }
    }
  }
`;

const PROJECTS_TEST_QUERY = gql`
  query ProjectsCacheTest {
    projects(organizationId: "org", first: 100) {
      edges {
        node {
          id
          name
        }
      }
    }
  }
`;

describe("project context cache", () => {
  it("keeps the current project when a second query reads the project list", () => {
    const cache = makeClient().cache;
    cache.writeQuery({
      query: CURRENT_PROJECT_TEST_QUERY,
      data: {
        currentProject: {
          __typename: "Project",
          id: "project-1",
          name: "acme",
          displayName: "Shop",
          status: "ACTIVE",
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-01T00:00:00Z",
          membership: { __typename: "Membership", domain: "project" },
        },
      },
    });
    cache.writeQuery({
      query: PROJECTS_TEST_QUERY,
      data: {
        projects: { __typename: "ProjectConnection", edges: [] },
      },
    });

    expect(cache.readQuery({ query: CURRENT_PROJECT_TEST_QUERY })).toMatchObject({
      currentProject: { id: "project-1", name: "acme" },
    });

    const projectId = cache.identify({ __typename: "Project", id: "project-1" });
    expect(projectId).toBeDefined();
    cache.evict({ id: projectId, fieldName: "membership" });
    expect(
      cache.readFragment({
        id: projectId,
        fragment: CURRENT_PROJECT_FRAGMENT,
        fragmentName: "CurrentProjectFields",
      }),
    ).toMatchObject({ id: "project-1", name: "acme", displayName: "Shop" });
  });
});
