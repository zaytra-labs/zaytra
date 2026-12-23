import { gql } from "@apollo/client";

export const INVITE_OPERATOR_MUTATION = gql`
  mutation InviteOperator($userId: ID!, $role: String!, $purpose: String!, $expiresInHours: Int) {
    inviteOperator(userId: $userId, role: $role, purpose: $purpose, expiresInHours: $expiresInHours)
  }
`;

export const CANCEL_OPERATOR_INVITATION_MUTATION = gql`
  mutation CancelOperatorInvitation($userId: ID!) {
    cancelOperatorInvitation(userId: $userId)
  }
`;

export const REVOKE_OPERATOR_MUTATION = gql`
  mutation RevokeOperator($userId: ID!) {
    revokeOperator(userId: $userId)
  }
`;

export const SET_PLATFORM_USER_BLOCKED_MUTATION = gql`
  mutation SetPlatformUserBlocked($userId: ID!, $blocked: Boolean!) {
    setPlatformUserBlocked(userId: $userId, blocked: $blocked)
  }
`;
