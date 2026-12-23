import type { ApiRole, ApiOrganizationMember, ApiProject } from "@/graphql/types";

export interface ProjectsSectionProps {
  projects: ApiProject[];
  loading?: boolean;
  error?: Error | null;
  onRetry: () => void;
  onProjectClick: (project: ApiProject) => void;
  onCreateProject: () => void;
}

export type RosterMember = ApiOrganizationMember & { role?: string };
export interface MembersSectionProps {
  members: RosterMember[];
  totalCount: number;
  error?: Error;
  previous?: () => void;
  next?: () => void;
  roles: ApiRole[];
  loading?: boolean;
  onInviteMember: () => void;
  onChangeRole: (memberId: string, roleId: string) => void;
  onRevokeRole: (userId: string) => void;
  onRemoveMember: (memberId: string) => void;
}

export interface RolesSectionProps {
  roles: ApiRole[];
  loading?: boolean;
  onCreateRole: () => void;
  onEditRole: (role: ApiRole) => void;
  onDeleteRole: (roleId: string) => void;
}
