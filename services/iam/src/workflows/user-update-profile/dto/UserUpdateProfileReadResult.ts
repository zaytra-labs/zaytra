export interface AvatarAttachment {
  readonly fileId: string;
  readonly attachmentId: string;
}

export interface UserUpdateProfileReadResult {
  readonly found: boolean;
  readonly avatar: AvatarAttachment | null;
}
