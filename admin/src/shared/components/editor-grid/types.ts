import type {
  CellDoubleClickedEvent,
  ColDef,
  RowDragEnterEvent,
  RowDragEndEvent,
} from "ag-grid-community";
import type { ICellSelection } from "@/shared/components/ag-grid-cell-selection";

// Generic row interface - requires at least an id
export interface IEditorRowBase {
  id: string;
}

// Edit tracking
export interface IFieldEdit<T = unknown> {
  originalValue: T;
  currentValue: T;
}

export interface IRowEdits {
  [field: string]: IFieldEdit;
}

// Props for the generic EditorGrid component
export interface IEditorGridProps<T extends IEditorRowBase> {
  // Data
  rows: T[];
  displayRows: T[];
  columns: ColDef<T>[];

  // Configuration
  selectableColumns: string[];
  clipboardStringFields?: string[];
  rowHeight?: number;
  headerHeight?: number;

  // Callbacks
  getRowClass?: (data: T) => string;
  getClipboardValue?: (data: T, field: string) => unknown;
  parseClipboardValue?: (field: string, value: unknown) => unknown;
  onSetFieldValue: (
    rowId: string,
    field: string,
    originalValue: unknown,
    newValue: unknown,
  ) => void;
  onSelectionEnter?: (cells: ICellSelection[]) => boolean | void;
  onCellDoubleClicked?: (event: CellDoubleClickedEvent<T>) => void;

  // Optional custom styles class
  className?: string;
  dataTestId?: string;

  // Row drag-drop support
  rowDragManaged?: boolean;
  onRowDragEnter?: (event: RowDragEnterEvent<T>) => void;
  onRowDragEnd?: (event: RowDragEndEvent<T>) => void;

  // Layout
  domLayout?: "normal" | "autoHeight" | "print";
}
