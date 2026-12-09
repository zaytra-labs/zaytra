import type { ApiRole, ApiMember, ApiProject } from "@/graphql/types";

export interface ProjectItemProps {
  project: ApiProject;
  onClick?: () => void;
}

export interface RoleCardProps {
  role: ApiRole;
  onEdit?: () => void;
  onDelete?: () => void;
}

export interface ProjectsSectionProps {
  projects: ApiProject[];
  loading?: boolean;
  onProjectClick: (project: ApiProject) => void;
  onCreateProject: () => void;
}

export interface MembersSectionProps {
  members: ApiMember[];
  roles: ApiRole[];
  loading?: boolean;
  onInviteMember: () => void;
  onChangeRole: (memberId: string, roleId: string) => void;
  onRemoveMember: (memberId: string) => void;
}

export interface RolesSectionProps {
  roles: ApiRole[];
  loading?: boolean;
  onCreateRole: () => void;
  onEditRole: (role: ApiRole) => void;
  onDeleteRole: (roleId: string) => void;
}
