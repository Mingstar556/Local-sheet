import type { Sheet, SheetImportPayload } from "./types";

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? "");
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function sanitizeFilename(title: string): string {
  const cleaned = (title || "local-sheet")
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "_")
    .replace(/\s+/g, " ");
  return cleaned || "local-sheet";
}

export function sheetToCsv(sheet: Sheet): string {
  const header = ["#", "Business / Task", ...sheet.columns.map((c) => c.label), "Done"];
  const lines = [header.map(escapeCsvCell).join(",")];

  sheet.rows.forEach((row, index) => {
    let done = 0;
    const checks = sheet.columns.map((col) => {
      if (row.checks[col.id]) {
        done++;
        return "Yes";
      }
      return "";
    });
    lines.push(
      [index + 1, row.name, ...checks, `${done}/${sheet.columns.length}`]
        .map(escapeCsvCell)
        .join(",")
    );
  });

  return "\uFEFF" + lines.join("\r\n");
}

export function sheetToTsv(sheet: Sheet): string {
  const header = ["#", "Business / Task", ...sheet.columns.map((c) => c.label), "Done"];
  const clean = (v: string | number) => String(v ?? "").replace(/[\t\r\n]+/g, " ");
  const lines = [header.map(clean).join("\t")];

  sheet.rows.forEach((row, index) => {
    let done = 0;
    const checks = sheet.columns.map((col) => {
      if (row.checks[col.id]) {
        done++;
        return "Yes";
      }
      return "";
    });
    lines.push(
      [index + 1, row.name, ...checks, `${done}/${sheet.columns.length}`]
        .map(clean)
        .join("\t")
    );
  });

  return lines.join("\n");
}

export function sheetToJson(sheet: Sheet): string {
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      title: sheet.title,
      theme: sheet.theme,
      columns: sheet.columns.map((c) => ({ id: c.id, label: c.label })),
      rows: sheet.rows.map((r) => ({ id: r.id, name: r.name, checks: r.checks })),
    },
    null,
    2
  );
}

export function parseSheetImport(raw: unknown): SheetImportPayload | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.columns) || obj.columns.length === 0) return null;

  const columns = obj.columns
    .filter((c): c is Record<string, unknown> => Boolean(c) && typeof c === "object")
    .map((c, idx) => ({
      id: typeof c.id === "string" && c.id.trim() ? c.id.trim() : undefined,
      label: typeof c.label === "string" && c.label.trim() ? c.label.trim() : `Check ${idx + 1}`,
    }));

  if (columns.length === 0) return null;

  const rows = Array.isArray(obj.rows)
    ? obj.rows
        .filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === "object")
        .map((r) => {
          const checks: Record<string, boolean> = {};
          if (r.checks && typeof r.checks === "object") {
            for (const [k, v] of Object.entries(r.checks as Record<string, unknown>)) {
              if (v) checks[k] = true;
            }
          }
          return {
            id: typeof r.id === "string" && r.id.trim() ? r.id.trim() : undefined,
            name: typeof r.name === "string" ? r.name : "",
            checks,
          };
        })
    : [];

  return {
    title: typeof obj.title === "string" ? obj.title.trim() : undefined,
    theme: obj.theme === "light" ? "light" : obj.theme === "dark" ? "dark" : undefined,
    columns,
    rows,
  };
}
