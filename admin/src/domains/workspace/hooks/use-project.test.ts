import { gql } from "@apollo/client";
import { describe, expect, it } from "vitest";
import { makeClient } from "@/graphql/apollo-client";
import { CURRENT_PROJECT_FRAGMENT } from "../graphql/fragments";

const CURRENT_PROJECT_TEST_QUERY = gql`
  query CurrentProjectCacheTest {
    projectQuery {
      currentProject {
        id
        name
        displayName
        status
        brand {
          squareLogo {
            id
            url
          }
        }
        timezone
        email
        locales
        defaultLocale
        createdAt
        updatedAt
        membership {
          domain
        }
      }
    }
  }
`;

const PROJECTS_TEST_QUERY = gql`
  query ProjectsCacheTest {
    projectQuery {
      projects(organizationId: "org", first: 100) {
        edges {
          node {
            id
            name
          }
        }
      }
    }
  }
`;

describe("project context cache", () => {
  it("keeps the current project when another query reads the project namespace", () => {
    const cache = makeClient().cache;
    cache.writeQuery({
      query: CURRENT_PROJECT_TEST_QUERY,
      data: {
        projectQuery: {
          __typename: "ProjectQuery",
          currentProject: {
            __typename: "Project",
            id: "project-1",
            name: "acme",
            displayName: "Shop",
            status: "ACTIVE",
            brand: { __typename: "ProjectBrand", squareLogo: null },
            timezone: "UTC",
            email: null,
            locales: ["EN"],
            defaultLocale: "EN",
            createdAt: "2026-01-01T00:00:00Z",
            updatedAt: "2026-01-01T00:00:00Z",
            membership: { __typename: "Membership", domain: "project" },
          },
        },
      },
    });
    cache.writeQuery({
      query: PROJECTS_TEST_QUERY,
      data: {
        projectQuery: {
          __typename: "ProjectQuery",
          projects: { __typename: "ProjectConnection", edges: [] },
        },
      },
    });

    expect(cache.readQuery({ query: CURRENT_PROJECT_TEST_QUERY })).toMatchObject({
      projectQuery: { currentProject: { id: "project-1", name: "acme" } },
    });

    const projectId = cache.identify({ __typename: "Project", name: "acme" });
    expect(projectId).toBeDefined();
    cache.evict({ id: projectId, fieldName: "membership" });
    expect(
      cache.readFragment({
        id: projectId,
        fragment: CURRENT_PROJECT_FRAGMENT,
        fragmentName: "CurrentProjectFields",
      }),
    ).toMatchObject({ id: "project-1", name: "acme", timezone: "UTC" });
  });
});
