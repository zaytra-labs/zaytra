import { gql } from "@apollo/client";

const AUDIT_ENTRY_FIELDS = gql`
  fragment AuditTimelineEntryFields on AuditEntry {
    __typename
    id
    action
    command
    occurredAt
    payload
    aggregate {
      id
      type
    }
    actor {
      id
      type
      user {
        id
        email
        firstName
        lastName
        avatar {
          url
        }
      }
    }
    operations {
      position
      type
      action
      target {
        id
        type
      }
      changes {
        path
        kind
        before {
          state
          value
        }
        after {
          state
          value
        }
      }
    }
    source {
      service
    }
  }
`;

export const AUDIT_ENTRIES_QUERY = gql`
  query AuditEntries($first: Int!, $after: String, $where: AuditEntryWhereInput) {
    auditQuery {
      auditEntries(first: $first, after: $after, where: $where) {
        edges {
          cursor
          node {
            ...AuditTimelineEntryFields
          }
        }
        pageInfo {
          hasNextPage
          hasPreviousPage
          startCursor
          endCursor
        }
        totalCount
      }
    }
  }
  ${AUDIT_ENTRY_FIELDS}
`;

export const AUDIT_TIMELINE_QUERY = gql`
  query AuditActivityLog($entityId: ID!, $first: Int!, $after: String) {
    auditQuery {
      activityLog(entityId: $entityId, first: $first, after: $after) {
        edges {
          cursor
          node {
            __typename
            ... on AuditEntry {
              ...AuditTimelineEntryFields
            }
            ... on AuditComment {
              id
              message
              createdAt
              entity {
                id
                type
              }
              author {
                id
                type
                user {
                  id
                  firstName
                  lastName
                  avatar {
                    url
                  }
                }
              }
            }
          }
        }
        pageInfo {
          hasNextPage
          hasPreviousPage
          startCursor
          endCursor
        }
        totalCount
      }
    }
  }
  ${AUDIT_ENTRY_FIELDS}
`;

export const AUDIT_COMMENT_CREATE_MUTATION = gql`
  mutation AuditCommentCreate($input: AuditCommentCreateInput!) {
    auditMutation {
      commentCreate(input: $input) {
        comment {
          id
        }
        userErrors {
          code
          field
          message
        }
      }
    }
  }
`;
