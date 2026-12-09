import { createModalStackHook } from "@/layouts/modals";
import type { IModalStackPayload } from "@/layouts/modals/types";
import type { ApiFile } from "@/graphql/types";

// ============================================================================
// Modal Types
// ============================================================================

export const MEDIA_UPLOAD_MODAL_TYPE = "media-upload";

// ============================================================================
// Payload Interfaces
// ============================================================================

export interface IUploadMediaModalPayload extends IModalStackPayload {
  /**
   * Show the media library as the first tab for picking already uploaded files (default true)
   */
  showLibrary?: boolean;
  /**
   * Accepted file types (e.g., "image/*,video/*")
   */
  accept?: string;
  /**
   * Maximum file size in MB
   */
  maxSize?: number;
  /**
   * Maximum number of files to upload or select
   */
  maxFiles?: number;
  /**
   * Single or multiple file selection; "single" limits upload to one file as well
   */
  selectionMode?: "single" | "multi";
  /**
   * File ids preselected in the library tab
   */
  initialSelection?: string[];
  /**
   * File ids hidden from the library tab
   */
  excludeIds?: string[];
  /**
   * Callback with uploaded or selected files
   */
  onConfirm?: (files: ApiFile[]) => void | Promise<void>;
}

// ============================================================================
// Module Augmentation for Type Safety
// ============================================================================

declare module "@/layouts/modals" {
  interface ModalStackPayloads {
    [MEDIA_UPLOAD_MODAL_TYPE]: IUploadMediaModalPayload;
  }
}

// ============================================================================
// Typed Hooks
// ============================================================================

/**
 * Hook to open media modal: library, file upload and URL tabs
 *
 * @example
 * ```tsx
 * const { push } = useUploadMediaModal();
 * push({
 *   accept: 'image/*',
 *   maxSize: 10,
 *   onConfirm: (files) => console.log('Selected:', files)
 * });
 * ```
 */
export const useUploadMediaModal = createModalStackHook(MEDIA_UPLOAD_MODAL_TYPE);
