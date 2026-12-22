import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "local-sheet-test-"));
process.env.LOCAL_SHEET_DB_PATH = path.join(tmpDir, "test.db");

const db = await import("../src/lib/db.ts");
const exp = await import("../src/lib/export.ts");

try {
  // Default sheet auto-seeded
  const initialSheets = db.listSheets();
  assert.equal(initialSheets.length, 1);
  const first = db.getSheet(initialSheets[0].id);
  assert.ok(first);
  assert.equal(first.columns.length, 3);
  assert.ok(first.rows.length > 0);

  // Add column + row + update check
  const col = db.addColumn(first.id, "Paid");
  assert.ok(col);
  const row = db.addRow(first.id, "Acme Co.");
  assert.ok(row);
  const changed = db.updateRows(first.id, [
    { id: row.id, name: "Acme, \"Inc.\"", checks: { [col.id]: true } },
  ]);
  assert.equal(changed, 1);

  const reloaded = db.getSheet(first.id)!;
  const savedRow = reloaded.rows.find((r) => r.id === row.id);
  assert.equal(savedRow?.name, "Acme, \"Inc.\"");
  assert.equal(savedRow?.checks[col.id], true);

  // Export CSV / TSV / JSON roundtrip
  const csv = exp.sheetToCsv(reloaded);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes("\"Acme, \"\"Inc.\"\"\""));
  assert.ok(csv.includes("Yes"));

  const tsv = exp.sheetToTsv(reloaded);
  assert.ok(tsv.includes("Business / Task\t"));

  const json = exp.sheetToJson(reloaded);
  const parsed = exp.parseSheetImport(JSON.parse(json));
  assert.ok(parsed);
  const imported = db.createSheet({ payload: parsed });
  assert.equal(imported.columns.length, reloaded.columns.length);
  assert.equal(imported.rows.length, reloaded.rows.length);

  // Delete column cleans checks
  assert.equal(db.deleteColumn(first.id, col.id), true);
  const afterColDel = db.getSheet(first.id)!;
  assert.equal(afterColDel.rows.find((r) => r.id === row.id)?.checks[col.id], undefined);

  // Clear checks
  assert.equal(db.clearSheetChecks(imported.id), true);
  const afterClear = db.getSheet(imported.id)!;
  assert.ok(afterClear.rows.every((r) => Object.keys(r.checks).length === 0));

  // Delete second sheet works; deleting last sheet fails
  assert.equal(db.deleteSheet(imported.id), true);
  assert.equal(db.deleteSheet(first.id), false);

  console.log("smoke tests passed");
} finally {
  db.closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
