export type Theme = "dark" | "light";

export interface SheetColumn {
  id: string;
  label: string;
  position: number;
}

export interface SheetRow {
  id: string;
  name: string;
  position: number;
  checks: Record<string, boolean>;
}

export interface SheetSummary {
  id: string;
  title: string;
  theme: Theme;
  rowCount: number;
  checkedCount: number;
  columnCount: number;
  updatedAt: string;
}

export interface Sheet {
  id: string;
  title: string;
  theme: Theme;
  columns: SheetColumn[];
  rows: SheetRow[];
  updatedAt: string;
}

export interface SheetImportPayload {
  title?: string;
  theme?: Theme;
  columns: Array<{ id?: string; label: string }>;
  rows: Array<{ id?: string; name?: string; checks?: Record<string, boolean> }>;
}
