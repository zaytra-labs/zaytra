import { gql } from "@apollo/client";

const AUDIT_ENTRY_FIELDS = gql`
  fragment AuditTimelineEntryFields on AuditEntry {
    __typename
    id
    action
    command
    occurredAt
    commandId
    groupId
    eventType
    scope
    recordedAt
    applications {
      appliedAt
      applicationSequence
      positions
      groupId
      subject {
        id
        type
      }
    }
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
      correlationId
    }
  }
`;

export const AUDIT_ENTRIES_QUERY = gql`
  query AuditEntries($first: Int!, $after: String, $where: AuditEntryWhereInput) {
    auditEntries(first: $first, after: $after, where: $where) {
      edges {
        node {
          ...AuditTimelineEntryFields
        }
        cursor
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
  ${AUDIT_ENTRY_FIELDS}
`;

export const AUDIT_TIMELINE_QUERY = gql`
  query AuditActivityLog($entityId: ID!, $first: Int!, $after: String) {
    auditActivityLog(entityId: $entityId, first: $first, after: $after) {
      canComment
      edges {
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
        cursor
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
  ${AUDIT_ENTRY_FIELDS}
`;

export const AUDIT_COMMENT_CREATE_MUTATION = gql`
  mutation AuditCommentCreate($input: AuditCommentCreateInput!) {
    auditCommentCreate(input: $input) {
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
`;

export const ORGANIZATION_AUDIT_QUERY = gql`
  query OrganizationAuditEntries($first: Int!, $after: String, $where: AuditEntryWhereInput) {
    auditEntries: organizationAuditEntries(first: $first, after: $after, where: $where) {
      edges {
        node {
          ...AuditTimelineEntryFields
        }
        cursor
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
  ${AUDIT_ENTRY_FIELDS}
`;
