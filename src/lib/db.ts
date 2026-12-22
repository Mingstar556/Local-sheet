import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { Sheet, SheetColumn, SheetImportPayload, SheetRow, SheetSummary, Theme } from "./types";

const DEFAULT_COLUMNS = ["Contacted", "Follow Up", "Done"];
const DEFAULT_ROWS = 8;

type DbRow = Record<string, unknown>;

let cachedDb: DatabaseSync | null = null;
let cachedPath: string | null = null;

function resolveDbPath(): string {
  const configured = process.env.LOCAL_SHEET_DB_PATH?.trim();
  if (configured) return path.resolve(configured);
  return path.join(process.cwd(), "data", "local-sheet.db");
}

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString("hex")}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS sheets (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      theme TEXT NOT NULL DEFAULT 'dark',
      position INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS columns (
      id TEXT PRIMARY KEY,
      sheet_id TEXT NOT NULL,
      label TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (sheet_id) REFERENCES sheets(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS rows (
      id TEXT PRIMARY KEY,
      sheet_id TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      checks_json TEXT NOT NULL DEFAULT '{}',
      position INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (sheet_id) REFERENCES sheets(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_columns_sheet_pos ON columns(sheet_id, position);
    CREATE INDEX IF NOT EXISTS idx_rows_sheet_pos ON rows(sheet_id, position);
  `);
}

function getDb(): DatabaseSync {
  const dbPath = resolveDbPath();
  if (cachedDb && cachedPath === dbPath) {
    return cachedDb;
  }

  if (cachedDb) {
    try {
      cachedDb.close();
    } catch {
      // Ignore close errors when swapping path in tests.
    }
  }

  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  initSchema(db);
  cachedDb = db;
  cachedPath = dbPath;

  ensureDefaultSheet(db);
  return db;
}

function ensureDefaultSheet(db: DatabaseSync): void {
  const row = db.prepare("SELECT COUNT(*) AS count FROM sheets").get() as DbRow | undefined;
  if (Number(row?.count ?? 0) > 0) return;

  const ts = nowIso();
  const sheetId = makeId("sh");

  db.exec("BEGIN");
  try {
    db.prepare(
      "INSERT INTO sheets (id, title, theme, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(sheetId, "Business List", "dark", 0, ts, ts);

    const insertCol = db.prepare(
      "INSERT INTO columns (id, sheet_id, label, position) VALUES (?, ?, ?, ?)"
    );
    DEFAULT_COLUMNS.forEach((label, idx) => {
      insertCol.run(makeId("col"), sheetId, label, idx);
    });

    const insertRow = db.prepare(
      "INSERT INTO rows (id, sheet_id, name, checks_json, position) VALUES (?, ?, ?, ?, ?)"
    );
    for (let i = 0; i < DEFAULT_ROWS; i++) {
      insertRow.run(makeId("row"), sheetId, "", "{}", i);
    }

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

function parseChecks(raw: unknown): Record<string, boolean> {
  if (typeof raw !== "string" || !raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (value) clean[key] = true;
    }
    return clean;
  } catch {
    return {};
  }
}

function touchSheet(db: DatabaseSync, sheetId: string): void {
  db.prepare("UPDATE sheets SET updated_at = ? WHERE id = ?").run(nowIso(), sheetId);
}

function normalizeTheme(value: unknown): Theme {
  return value === "light" ? "light" : "dark";
}

export function listSheets(): SheetSummary[] {
  const db = getDb();
  const sheets = db
    .prepare("SELECT id, title, theme, updated_at FROM sheets ORDER BY position ASC, created_at ASC")
    .all() as DbRow[];

  const colCountStmt = db.prepare("SELECT COUNT(*) AS count FROM columns WHERE sheet_id = ?");
  const rowStatsStmt = db.prepare("SELECT checks_json FROM rows WHERE sheet_id = ?");

  return sheets.map((s) => {
    const id = String(s.id);
    const colCount = Number((colCountStmt.get(id) as DbRow | undefined)?.count ?? 0);
    const rows = rowStatsStmt.all(id) as DbRow[];
    let checkedCount = 0;
    for (const r of rows) {
      checkedCount += Object.keys(parseChecks(r.checks_json)).length;
    }

    return {
      id,
      title: String(s.title),
      theme: normalizeTheme(s.theme),
      rowCount: rows.length,
      checkedCount,
      columnCount: colCount,
      updatedAt: String(s.updated_at),
    };
  });
}

export function getSheet(sheetId: string): Sheet | null {
  const db = getDb();
  const sheet = db
    .prepare("SELECT id, title, theme, updated_at FROM sheets WHERE id = ?")
    .get(sheetId) as DbRow | undefined;

  if (!sheet) return null;

  const colRows = db
    .prepare("SELECT id, label, position FROM columns WHERE sheet_id = ? ORDER BY position ASC")
    .all(sheetId) as DbRow[];

  const columns: SheetColumn[] = colRows.map((c) => ({
    id: String(c.id),
    label: String(c.label),
    position: Number(c.position),
  }));

  const rowRecords = db
    .prepare("SELECT id, name, checks_json, position FROM rows WHERE sheet_id = ? ORDER BY position ASC")
    .all(sheetId) as DbRow[];

  const validColIds = new Set(columns.map((c) => c.id));
  const rows: SheetRow[] = rowRecords.map((r) => {
    const rawChecks = parseChecks(r.checks_json);
    const checks: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(rawChecks)) {
      if (v && validColIds.has(k)) checks[k] = true;
    }
    return {
      id: String(r.id),
      name: String(r.name),
      position: Number(r.position),
      checks,
    };
  });

  return {
    id: String(sheet.id),
    title: String(sheet.title),
    theme: normalizeTheme(sheet.theme),
    columns,
    rows,
    updatedAt: String(sheet.updated_at),
  };
}

export function createSheet(input?: { title?: string; theme?: Theme; payload?: SheetImportPayload }): Sheet {
  const db = getDb();
  const ts = nowIso();
  const sheetId = makeId("sh");
  const posRow = db.prepare("SELECT COALESCE(MAX(position), -1) + 1 AS nextPos FROM sheets").get() as DbRow;
  const nextPos = Number(posRow.nextPos ?? 0);

  const payload = input?.payload;
  const title = (input?.title || payload?.title || `Sheet ${nextPos + 1}`).trim() || `Sheet ${nextPos + 1}`;
  const theme = normalizeTheme(input?.theme ?? payload?.theme ?? "dark");

  db.exec("BEGIN");
  try {
    db.prepare(
      "INSERT INTO sheets (id, title, theme, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(sheetId, title, theme, nextPos, ts, ts);

    const insertCol = db.prepare(
      "INSERT INTO columns (id, sheet_id, label, position) VALUES (?, ?, ?, ?)"
    );
    const insertRow = db.prepare(
      "INSERT INTO rows (id, sheet_id, name, checks_json, position) VALUES (?, ?, ?, ?, ?)"
    );

    if (payload) {
      const colIdMap = new Map<string, string>();
      payload.columns.forEach((col, idx) => {
        const newColId = makeId("col");
        if (col.id) colIdMap.set(col.id, newColId);
        insertCol.run(newColId, sheetId, col.label || `Check ${idx + 1}`, idx);
      });

      payload.rows.forEach((row, idx) => {
        const mappedChecks: Record<string, boolean> = {};
        if (row.checks) {
          for (const [oldColId, val] of Object.entries(row.checks)) {
            const newColId = colIdMap.get(oldColId);
            if (val && newColId) mappedChecks[newColId] = true;
          }
        }
        insertRow.run(makeId("row"), sheetId, row.name ?? "", JSON.stringify(mappedChecks), idx);
      });
    } else {
      DEFAULT_COLUMNS.forEach((label, idx) => {
        insertCol.run(makeId("col"), sheetId, label, idx);
      });
      for (let i = 0; i < DEFAULT_ROWS; i++) {
        insertRow.run(makeId("row"), sheetId, "", "{}", i);
      }
    }

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return getSheet(sheetId)!;
}

export function updateSheetMeta(
  sheetId: string,
  patch: { title?: string; theme?: Theme }
): Sheet | null {
  const db = getDb();
  const existing = db.prepare("SELECT id, title, theme FROM sheets WHERE id = ?").get(sheetId) as DbRow | undefined;
  if (!existing) return null;

  const title = patch.title !== undefined ? patch.title : String(existing.title);
  const theme = patch.theme !== undefined ? normalizeTheme(patch.theme) : normalizeTheme(existing.theme);

  db.prepare("UPDATE sheets SET title = ?, theme = ?, updated_at = ? WHERE id = ?").run(
    title,
    theme,
    nowIso(),
    sheetId
  );

  return getSheet(sheetId);
}

export function deleteSheet(sheetId: string): boolean {
  const db = getDb();
  const countRow = db.prepare("SELECT COUNT(*) AS count FROM sheets").get() as DbRow;
  if (Number(countRow.count ?? 0) <= 1) {
    return false;
  }
  const result = db.prepare("DELETE FROM sheets WHERE id = ?").run(sheetId);
  return Number(result.changes ?? 0) > 0;
}

export function clearSheetChecks(sheetId: string): boolean {
  const db = getDb();
  const exists = db.prepare("SELECT id FROM sheets WHERE id = ?").get(sheetId);
  if (!exists) return false;

  db.prepare("UPDATE rows SET checks_json = '{}' WHERE sheet_id = ?").run(sheetId);
  touchSheet(db, sheetId);
  return true;
}

export function addRow(sheetId: string, name = "", id?: string): SheetRow | null {
  const db = getDb();
  const exists = db.prepare("SELECT id FROM sheets WHERE id = ?").get(sheetId);
  if (!exists) return null;

  const posRow = db
    .prepare("SELECT COALESCE(MAX(position), -1) + 1 AS nextPos FROM rows WHERE sheet_id = ?")
    .get(sheetId) as DbRow;
  const position = Number(posRow.nextPos ?? 0);
  const rowId = id && id.trim() ? id.trim() : makeId("row");

  db.prepare(
    "INSERT INTO rows (id, sheet_id, name, checks_json, position) VALUES (?, ?, ?, '{}', ?)"
  ).run(rowId, sheetId, name, position);
  touchSheet(db, sheetId);

  return { id: rowId, name, position, checks: {} };
}

export function updateRows(
  sheetId: string,
  updates: Array<{ id: string; name?: string; checks?: Record<string, boolean> }>
): number {
  const db = getDb();
  const exists = db.prepare("SELECT id FROM sheets WHERE id = ?").get(sheetId);
  if (!exists) return 0;

  const selectRow = db.prepare("SELECT id, name, checks_json FROM rows WHERE id = ? AND sheet_id = ?");
  const updateRow = db.prepare("UPDATE rows SET name = ?, checks_json = ? WHERE id = ? AND sheet_id = ?");

  let changed = 0;
  db.exec("BEGIN");
  try {
    for (const item of updates) {
      const current = selectRow.get(item.id, sheetId) as DbRow | undefined;
      if (!current) continue;
      const nextName = item.name !== undefined ? item.name : String(current.name);
      let nextChecks = parseChecks(current.checks_json);
      if (item.checks !== undefined) {
        nextChecks = {};
        for (const [k, v] of Object.entries(item.checks)) {
          if (v) nextChecks[k] = true;
        }
      }
      updateRow.run(nextName, JSON.stringify(nextChecks), item.id, sheetId);
      changed++;
    }
    if (changed > 0) touchSheet(db, sheetId);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return changed;
}

export function deleteRow(sheetId: string, rowId: string): boolean {
  const db = getDb();
  const result = db.prepare("DELETE FROM rows WHERE id = ? AND sheet_id = ?").run(rowId, sheetId);
  if (Number(result.changes ?? 0) > 0) {
    touchSheet(db, sheetId);
    return true;
  }
  return false;
}

export function addColumn(sheetId: string, label?: string, id?: string): SheetColumn | null {
  const db = getDb();
  const exists = db.prepare("SELECT id FROM sheets WHERE id = ?").get(sheetId);
  if (!exists) return null;

  const posRow = db
    .prepare("SELECT COALESCE(MAX(position), -1) + 1 AS nextPos FROM columns WHERE sheet_id = ?")
    .get(sheetId) as DbRow;
  const position = Number(posRow.nextPos ?? 0);
  const colId = id && id.trim() ? id.trim() : makeId("col");
  const colLabel = label !== undefined && label.trim() ? label.trim() : `Check ${position + 1}`;

  db.prepare(
    "INSERT INTO columns (id, sheet_id, label, position) VALUES (?, ?, ?, ?)"
  ).run(colId, sheetId, colLabel, position);
  touchSheet(db, sheetId);

  return { id: colId, label: colLabel, position };
}

export function updateColumn(sheetId: string, colId: string, label: string): boolean {
  const db = getDb();
  const result = db
    .prepare("UPDATE columns SET label = ? WHERE id = ? AND sheet_id = ?")
    .run(label, colId, sheetId);
  if (Number(result.changes ?? 0) > 0) {
    touchSheet(db, sheetId);
    return true;
  }
  return false;
}

export function deleteColumn(sheetId: string, colId: string): boolean {
  const db = getDb();
  const countRow = db
    .prepare("SELECT COUNT(*) AS count FROM columns WHERE sheet_id = ?")
    .get(sheetId) as DbRow;
  if (Number(countRow.count ?? 0) <= 1) return false;

  db.exec("BEGIN");
  try {
    const result = db.prepare("DELETE FROM columns WHERE id = ? AND sheet_id = ?").run(colId, sheetId);
    if (Number(result.changes ?? 0) === 0) {
      db.exec("ROLLBACK");
      return false;
    }

    const rows = db.prepare("SELECT id, checks_json FROM rows WHERE sheet_id = ?").all(sheetId) as DbRow[];
    const updateChecks = db.prepare("UPDATE rows SET checks_json = ? WHERE id = ?");
    for (const r of rows) {
      const checks = parseChecks(r.checks_json);
      if (colId in checks) {
        delete checks[colId];
        updateChecks.run(JSON.stringify(checks), String(r.id));
      }
    }

    touchSheet(db, sheetId);
    db.exec("COMMIT");
    return true;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function closeDb(): void {
  if (cachedDb) {
    try {
      cachedDb.close();
    } catch {
      // Ignore close errors.
    }
    cachedDb = null;
    cachedPath = null;
  }
}
