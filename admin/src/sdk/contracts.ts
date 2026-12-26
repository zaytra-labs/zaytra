import type { ComponentType, ReactNode, RefObject } from "react";
import type { AgGridReact } from "ag-grid-react";
import type { ColDef, GetRowIdParams, GridOptions } from "ag-grid-community";
import {
  type AdminExtensionDescriptor,
  type AdminExtensionIcon,
  ADMIN_SLOTS as CONTRACT_SLOTS,
} from "../../../packages/admin-contract/src/descriptor";

/** Tenant slots of the Admin and operator slots of the Ops console. */
export const ADMIN_SLOTS = CONTRACT_SLOTS;
export type AdminSlotName = keyof typeof ADMIN_SLOTS;
export const ADMIN_SLOT_NAMES = Object.keys(ADMIN_SLOTS) as AdminSlotName[];
export type AdminExtensionScope = (typeof ADMIN_SLOTS)[AdminSlotName]["scope"];

export type AdminModalResult<TResult> =
  | { status: "submitted"; data: TResult }
  | { status: "cancelled"; reason: "closed" | "owner-disposed" };

/** Shell modals that an extension can open with its own input and get a result from. */
export interface CoreModalContractMap {
  "media.file.picker": {
    input: { multiple?: boolean; accept?: string[] };
    result: { fileIds: string[] };
  };
}

export interface AdminModalApi {
  /** Open a modal declared in the extension's `modals`. */
  open<TPayload, TResult>(modalId: string, payload: TPayload): Promise<AdminModalResult<TResult>>;
  openCore<TKey extends keyof CoreModalContractMap>(
    modal: TKey,
    input: CoreModalContractMap[TKey]["input"],
  ): Promise<AdminModalResult<CoreModalContractMap[TKey]["result"]>>;
  closeCurrent<TResult>(result?: TResult): void;
  setCurrentDirty(dirty: boolean): void;
}

export interface AdminNavigationApi {
  /** Path inside the extension page. */
  openPath(path: string): void;
  replacePath(path: string): void;
  /** Path of a shell page inside the current project, for example `/system/settings/general`. */
  openCorePath(path: string): void;
}

export interface TypedDocumentNodeLike<TData, TVariables> {
  readonly kind: "Document";
  readonly __apiType?: (variables: TVariables) => TData;
}

export interface AdminGraphqlApi {
  query<TData, TVariables>(
    document: TypedDocumentNodeLike<TData, TVariables>,
    variables: TVariables,
  ): Promise<TData>;
  mutate<TData, TVariables>(
    document: TypedDocumentNodeLike<TData, TVariables>,
    variables: TVariables,
  ): Promise<TData>;
}

export interface AdminNotificationsApi {
  success(message: string, description?: string): void;
  error(message: string, description?: string): void;
  info(message: string, description?: string): void;
  warning(message: string, description?: string): void;
}

export interface AdminPageLayoutProps {
  title?: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  actions?: ReactNode;
  onBack?: () => void;
  onCreate?: (() => void) | null;
  /** Lists and grids: the content takes the whole width of the screen */
  fullWidth?: boolean;
  children: ReactNode;
}

export interface AdminModalLayoutProps {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
  /** Width of the content card, `md` by default */
  size?: "sm" | "md" | "lg";
}

export type AdminDataGridProps<TRowData> = Omit<
  GridOptions<TRowData>,
  "theme" | "rowData" | "columnDefs" | "getRowId"
> & {
  rowData: readonly TRowData[];
  columnDefs: readonly ColDef<TRowData>[];
  getRowId: (params: GetRowIdParams<TRowData>) => string;
  height?: number | string;
  gridRef?: RefObject<AgGridReact<TRowData> | null>;
  onRemove?: (row: TRowData) => Promise<{ userErrors: ReadonlyArray<{ message: string }> }>;
  onRemoved?: () => unknown | Promise<unknown>;
  actionsDisabled?: boolean;
  getEntityLabel?: (row: TRowData) => string;
};

/**
 * Components that depend on the shell layout (page, modal frame, themed table). The shell
 * provides them via the SDK so that a module does not import shell internals.
 */
export interface AdminUiApi {
  Page: ComponentType<AdminPageLayoutProps>;
  ModalLayout: ComponentType<AdminModalLayoutProps>;
  LoadingContent: ComponentType;
  DataGrid: <TRowData>(props: AdminDataGridProps<TRowData>) => ReactNode;
}

export interface AdminExtensionIdentity {
  readonly key: string;
  readonly kind: AdminExtensionDescriptor["owner"]["kind"];
  /** Owning service or App code. */
  readonly code: string;
  readonly module: string;
  readonly version: string;
  readonly installationId: string | null;
  readonly displayName: string;
  readonly description: string;
  readonly icon: AdminExtensionIcon | null;
}

/** Organization and project in which the module is open. */
export interface AdminProjectContext {
  readonly scope: "project";
  readonly orgName: string;
  readonly projectName: string;
  /** Scopes granted to the App installation; empty for service extensions. */
  readonly grantedScopes: readonly string[];
}

export interface AdminOrganizationContext {
  readonly scope: "organization";
  readonly organizationId: string;
  readonly orgName: string;
  readonly projectName?: never;
  readonly grantedScopes: readonly string[];
}

/** The operator console. Every Ops operation checks the operator's capabilities again. */
export interface AdminOperatorContext {
  readonly scope: "operator";
  /** Capabilities of the signed-in operator. */
  readonly capabilities: readonly string[];
  /** Always empty: operator extensions are service modules without App scopes. */
  readonly grantedScopes: readonly string[];
}

/** An operator slot of one organization's page. Its GraphQL calls target that organization. */
export interface AdminOperatorOrganizationContext extends AdminOperatorContext {
  readonly organizationId: string;
}

export type AdminSurfaceContext =
  AdminProjectContext | AdminOrganizationContext | AdminOperatorContext;

export interface AdminSdk {
  /** Live IAM decision on this tenant surface. UI visibility only. */
  readonly checkPermission: (resource: string, action: string) => Promise<boolean>;
  readonly extension: AdminExtensionIdentity;
  readonly context: AdminSurfaceContext;
  readonly modals: AdminModalApi;
  readonly navigation: AdminNavigationApi;
  readonly graphql: AdminGraphqlApi;
  readonly notifications: AdminNotificationsApi;
  readonly ui: AdminUiApi;
}

export interface AdminPageProps {
  sdk: AdminSdk;
  route: {
    /** Path inside the extension page. */
    path: string;
    searchParams: Readonly<Record<string, string | string[]>>;
  };
}

export interface AdminModalProps<TPayload = unknown> {
  sdk: AdminSdk;
  payload: TPayload;
}

/** Context that the shell passes to each slot. */
export interface AdminSlotContextMap {
  "project.settings.tabs": AdminProjectSlotContext;
  "project.settings.sections": AdminProjectSlotContext;
  "workspace.organization.sections": AdminOrganizationContext;
  "workspace.organization.tabs": AdminOrganizationContext;
  "platform.navigation": AdminOperatorContext;
  "platform.organization.sections": AdminOperatorOrganizationContext;
  "platform.organization.tabs": AdminOperatorOrganizationContext;
  "platform.overview.widgets": AdminOperatorContext;
}

export interface AdminProjectSlotContext {
  readonly orgName: string;
  readonly projectName: string;
  readonly projectId: string;
}

// Each contract slot receives its own context.
type SlotContextsCoverSlots =
  Exclude<AdminSlotName, keyof AdminSlotContextMap> extends never ? true : never;
const slotContextsCoverSlots: SlotContextsCoverSlots = true;
void slotContextsCoverSlots;

export interface AdminSlotProps<TSlot extends AdminSlotName = AdminSlotName> {
  sdk: AdminSdk;
  context: AdminSlotContextMap[TSlot];
}

export type AdminPageComponent = ComponentType<AdminPageProps>;
export type AdminModalComponent<TPayload = unknown> = ComponentType<AdminModalProps<TPayload>>;
export type AdminSlotComponent<TSlot extends AdminSlotName = AdminSlotName> = ComponentType<
  AdminSlotProps<TSlot>
>;
