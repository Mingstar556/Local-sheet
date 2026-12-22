"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { parseSheetImport, sanitizeFilename, sheetToCsv, sheetToJson, sheetToTsv } from "@/lib/export";
import { initTelegramMiniApp, triggerHapticSelection } from "@/lib/telegram";
import type { Sheet, SheetSummary, Theme } from "@/lib/types";
import { SheetGrid } from "./SheetGrid";

const LEGACY_STORAGE_KEY = "local_check_sheet_v1";

interface SheetAppProps {
  initialSheets: SheetSummary[];
  initialSheet: Sheet;
}

type SaveState = "Saved" | "Saving..." | "Save failed" | "Copied!";

function makeTempId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

function downloadBlob(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function SheetApp({ initialSheets, initialSheet }: SheetAppProps) {
  const [sheets, setSheets] = useState<SheetSummary[]>(initialSheets);
  const [sheet, setSheet] = useState<Sheet>(initialSheet);
  const [filterText, setFilterText] = useState("");
  const [saveState, setSaveState] = useState<SaveState>("Saved");
  const [exportOpen, setExportOpen] = useState(false);
  const [legacyRaw, setLegacyRaw] = useState<string | null>(null);

  const inputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const exportWrapRef = useRef<HTMLDivElement>(null);

  const pendingRowsRef = useRef<Map<string, { id: string; name?: string; checks?: Record<string, boolean> }>>(
    new Map()
  );
  const rowFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const metaTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const colTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const pendingFocusRowIdRef = useRef<string | null>(null);
  const activeSheetIdRef = useRef(sheet.id);
  activeSheetIdRef.current = sheet.id;

  // Apply theme attribute to document element
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", sheet.theme);
    document.title = sheet.title || "Local Sheet";
  }, [sheet.theme, sheet.title]);

  // Init Telegram Mini App bridge when opened inside Telegram
  useEffect(() => {
    const wa = initTelegramMiniApp();
    if (wa?.colorScheme && wa.colorScheme !== sheet.theme) {
      // Keep user's explicit saved theme; only apply Telegram scheme on first-time untouched usage if desired.
      wa.setBackgroundColor?.(sheet.theme === "dark" ? "#0f1115" : "#f3f4f6");
      wa.setHeaderColor?.(sheet.theme === "dark" ? "#14171d" : "#ffffff");
    }
    // Check for legacy browser localStorage data from the old static app
    try {
      const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (raw) {
        const parsed = parseSheetImport(JSON.parse(raw));
        if (parsed) setLegacyRaw(raw);
      }
    } catch {
      // Ignore invalid legacy data.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Close export menu on outside click
  useEffect(() => {
    if (!exportOpen) return;
    const onDown = (e: MouseEvent) => {
      if (exportWrapRef.current && !exportWrapRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [exportOpen]);

  // Focus newly added row
  useEffect(() => {
    const targetId = pendingFocusRowIdRef.current;
    if (!targetId) return;
    const el = inputRefs.current.get(targetId);
    if (el) {
      el.focus();
      pendingFocusRowIdRef.current = null;
    }
  }, [sheet.rows]);

  const flushRows = useCallback(async (sheetId: string) => {
    if (rowFlushTimerRef.current) {
      clearTimeout(rowFlushTimerRef.current);
      rowFlushTimerRef.current = null;
    }
    const batch = Array.from(pendingRowsRef.current.values());
    if (batch.length === 0) return;
    pendingRowsRef.current.clear();

    try {
      const res = await fetch(`/api/sheets/${sheetId}/rows`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updates: batch }),
      });
      if (!res.ok) throw new Error("Failed to save rows");
      setSaveState("Saved");
    } catch {
      setSaveState("Save failed");
    }
  }, []);

  const scheduleRowSave = useCallback(
    (sheetId: string, update: { id: string; name?: string; checks?: Record<string, boolean> }) => {
      const prev = pendingRowsRef.current.get(update.id);
      pendingRowsRef.current.set(update.id, {
        id: update.id,
        name: update.name !== undefined ? update.name : prev?.name,
        checks: update.checks !== undefined ? update.checks : prev?.checks,
      });
      setSaveState("Saving...");
      if (rowFlushTimerRef.current) clearTimeout(rowFlushTimerRef.current);
      rowFlushTimerRef.current = setTimeout(() => {
        void flushRows(sheetId);
      }, 150);
    },
    [flushRows]
  );

  // Flush pending edits when tab hides
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        void flushRows(activeSheetIdRef.current);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [flushRows]);

  const refreshSummaries = useCallback(async () => {
    try {
      const res = await fetch("/api/sheets", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { sheets: SheetSummary[] };
      setSheets(data.sheets);
    } catch {
      // Ignore transient summary refresh error.
    }
  }, []);

  const switchSheet = useCallback(
    async (targetId: string) => {
      if (targetId === sheet.id) return;
      await flushRows(sheet.id);
      try {
        const res = await fetch(`/api/sheets/${targetId}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { sheet: Sheet };
        setSheet(data.sheet);
        setFilterText("");
        setSaveState("Saved");
      } catch {
        setSaveState("Save failed");
      }
    },
    [flushRows, sheet.id]
  );

  const createNewSheet = useCallback(async () => {
    await flushRows(sheet.id);
    try {
      const res = await fetch("/api/sheets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ theme: sheet.theme }),
      });
      if (!res.ok) throw new Error("Create failed");
      const data = (await res.json()) as { sheet: Sheet; sheets: SheetSummary[] };
      setSheets(data.sheets);
      setSheet(data.sheet);
      setFilterText("");
      setSaveState("Saved");
    } catch {
      setSaveState("Save failed");
    }
  }, [flushRows, sheet.id, sheet.theme]);

  const handleDeleteSheet = useCallback(
    async (targetId: string, title: string) => {
      if (sheets.length <= 1) return;
      if (!confirm(`Delete sheet "${title}"?`)) return;
      try {
        const res = await fetch(`/api/sheets/${targetId}`, { method: "DELETE" });
        if (!res.ok) return;
        const data = (await res.json()) as { sheets: SheetSummary[] };
        setSheets(data.sheets);
        if (sheet.id === targetId && data.sheets[0]) {
          const nextRes = await fetch(`/api/sheets/${data.sheets[0].id}`, { cache: "no-store" });
          if (nextRes.ok) {
            const nextData = (await nextRes.json()) as { sheet: Sheet };
            setSheet(nextData.sheet);
          }
        }
      } catch {
        setSaveState("Save failed");
      }
    },
    [sheet.id, sheets.length]
  );

  const handleTitleChange = useCallback((nextTitle: string) => {
    const id = activeSheetIdRef.current;
    setSheet((prev) => ({ ...prev, title: nextTitle }));
    setSheets((prev) => prev.map((s) => (s.id === id ? { ...s, title: nextTitle || "Untitled" } : s)));
    setSaveState("Saving...");
    if (metaTimerRef.current) clearTimeout(metaTimerRef.current);
    metaTimerRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/sheets/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: nextTitle }),
        });
        setSaveState(res.ok ? "Saved" : "Save failed");
      } catch {
        setSaveState("Save failed");
      }
    }, 200);
  }, []);

  const handleToggleTheme = useCallback(async () => {
    const nextTheme: Theme = sheet.theme === "dark" ? "light" : "dark";
    setSheet((prev) => ({ ...prev, theme: nextTheme }));
    try {
      await fetch(`/api/sheets/${sheet.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ theme: nextTheme }),
      });
    } catch {
      // Theme still applies locally.
    }
  }, [sheet.id, sheet.theme]);

  const handleNameChange = useCallback(
    (rowId: string, name: string) => {
      setSheet((prev) => ({
        ...prev,
        rows: prev.rows.map((r) => (r.id === rowId ? { ...r, name } : r)),
      }));
      scheduleRowSave(activeSheetIdRef.current, { id: rowId, name });
    },
    [scheduleRowSave]
  );

  const handleToggleCheck = useCallback(
    (rowId: string, colId: string, checked: boolean) => {
      triggerHapticSelection();
      let updatedChecks: Record<string, boolean> = {};
      setSheet((prev) => ({
        ...prev,
        rows: prev.rows.map((r) => {
          if (r.id !== rowId) return r;
          const nextChecks = { ...r.checks };
          if (checked) nextChecks[colId] = true;
          else delete nextChecks[colId];
          updatedChecks = nextChecks;
          return { ...r, checks: nextChecks };
        }),
      }));
      scheduleRowSave(activeSheetIdRef.current, { id: rowId, checks: updatedChecks });
    },
    [scheduleRowSave]
  );

  const handleAddRow = useCallback(async (focus = true) => {
    const sheetId = activeSheetIdRef.current;
    const tempId = makeTempId("row");
    if (focus) pendingFocusRowIdRef.current = tempId;
    setSheet((prev) => ({
      ...prev,
      rows: [...prev.rows, { id: tempId, name: "", position: prev.rows.length, checks: {} }],
    }));
    setSaveState("Saving...");
    try {
      const res = await fetch(`/api/sheets/${sheetId}/rows`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: tempId, name: "" }),
      });
      setSaveState(res.ok ? "Saved" : "Save failed");
    } catch {
      setSaveState("Save failed");
    }
  }, []);

  const handleDeleteRow = useCallback(async (rowId: string) => {
    const sheetId = activeSheetIdRef.current;
    pendingRowsRef.current.delete(rowId);
    setSheet((prev) => ({
      ...prev,
      rows: prev.rows.filter((r) => r.id !== rowId),
    }));
    setSaveState("Saving...");
    try {
      const res = await fetch(`/api/sheets/${sheetId}/rows?rowId=${encodeURIComponent(rowId)}`, {
        method: "DELETE",
      });
      setSaveState(res.ok ? "Saved" : "Save failed");
    } catch {
      setSaveState("Save failed");
    }
  }, []);

  const handleAddColumn = useCallback(async () => {
    const sheetId = activeSheetIdRef.current;
    const tempId = makeTempId("col");
    const label = `Check ${sheet.columns.length + 1}`;
    setSheet((prev) => ({
      ...prev,
      columns: [...prev.columns, { id: tempId, label, position: prev.columns.length }],
    }));
    setSaveState("Saving...");
    try {
      const res = await fetch(`/api/sheets/${sheetId}/columns`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: tempId, label }),
      });
      setSaveState(res.ok ? "Saved" : "Save failed");
    } catch {
      setSaveState("Save failed");
    }
  }, [sheet.columns.length]);

  const handleColumnLabelChange = useCallback((colId: string, label: string) => {
    const sheetId = activeSheetIdRef.current;
    setSheet((prev) => ({
      ...prev,
      columns: prev.columns.map((c) => (c.id === colId ? { ...c, label } : c)),
    }));
    setSaveState("Saving...");
    const existing = colTimersRef.current.get(colId);
    if (existing) clearTimeout(existing);
    colTimersRef.current.set(
      colId,
      setTimeout(async () => {
        try {
          const res = await fetch(`/api/sheets/${sheetId}/columns`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ colId, label }),
          });
          setSaveState(res.ok ? "Saved" : "Save failed");
        } catch {
          setSaveState("Save failed");
        }
      }, 200)
    );
  }, []);

  const handleDeleteColumn = useCallback(
    async (colId: string, label: string) => {
      if (sheet.columns.length <= 1) return;
      if (!confirm(`Remove "${label}" column and its checks?`)) return;
      const sheetId = activeSheetIdRef.current;
      setSheet((prev) => ({
        ...prev,
        columns: prev.columns.filter((c) => c.id !== colId),
        rows: prev.rows.map((r) => {
          if (!(colId in r.checks)) return r;
          const next = { ...r.checks };
          delete next[colId];
          return { ...r, checks: next };
        }),
      }));
      setSaveState("Saving...");
      try {
        const res = await fetch(`/api/sheets/${sheetId}/columns?colId=${encodeURIComponent(colId)}`, {
          method: "DELETE",
        });
        setSaveState(res.ok ? "Saved" : "Save failed");
      } catch {
        setSaveState("Save failed");
      }
    },
    [sheet.columns.length]
  );

  const handleClearChecks = useCallback(async () => {
    if (!confirm("Uncheck all boxes in this sheet?")) return;
    const sheetId = activeSheetIdRef.current;
    pendingRowsRef.current.clear();
    setSheet((prev) => ({
      ...prev,
      rows: prev.rows.map((r) => ({ ...r, checks: {} })),
    }));
    setSaveState("Saving...");
    try {
      const res = await fetch(`/api/sheets/${sheetId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clearChecks: true }),
      });
      setSaveState(res.ok ? "Saved" : "Save failed");
    } catch {
      setSaveState("Save failed");
    }
  }, []);

  const indexById = useMemo(() => {
    const map = new Map<string, number>();
    sheet.rows.forEach((r, i) => map.set(r.id, i));
    return map;
  }, [sheet.rows]);

  const filteredRows = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return sheet.rows;
    return sheet.rows.filter((r) => r.name.toLowerCase().includes(q));
  }, [filterText, sheet.rows]);

  const stats = useMemo(() => {
    let named = 0;
    let checked = 0;
    for (const row of sheet.rows) {
      if (row.name.trim()) named++;
      for (const col of sheet.columns) {
        if (row.checks[col.id]) checked++;
      }
    }
    return {
      named,
      checked,
      total: sheet.rows.length * sheet.columns.length,
    };
  }, [sheet.columns, sheet.rows]);

  const handleRowKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>, visibleIndex: number) => {
      if (e.key === "Enter" || e.key === "ArrowDown") {
        e.preventDefault();
        const nextRow = filteredRows[visibleIndex + 1];
        if (nextRow) {
          inputRefs.current.get(nextRow.id)?.focus();
        } else if (e.key === "Enter" && !filterText.trim()) {
          void handleAddRow(true);
        }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        const prevRow = filteredRows[visibleIndex - 1];
        if (prevRow) {
          inputRefs.current.get(prevRow.id)?.focus();
        }
      }
    },
    [filterText, filteredRows, handleAddRow]
  );

  const handleExportCsv = () => {
    setExportOpen(false);
    downloadBlob(sheetToCsv(sheet), `${sanitizeFilename(sheet.title)}.csv`, "text/csv;charset=utf-8;");
  };

  const handleExportJson = () => {
    setExportOpen(false);
    downloadBlob(sheetToJson(sheet), `${sanitizeFilename(sheet.title)}.json`, "application/json;charset=utf-8;");
  };

  const handleCopyTsv = async () => {
    setExportOpen(false);
    try {
      await navigator.clipboard.writeText(sheetToTsv(sheet));
      setSaveState("Copied!");
      setTimeout(() => setSaveState("Saved"), 1500);
    } catch {
      downloadBlob(sheetToTsv(sheet), `${sanitizeFilename(sheet.title)}.tsv`, "text/tab-separated-values;charset=utf-8;");
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const res = await fetch("/api/sheets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ importData: parsed }),
      });
      if (!res.ok) {
        alert("Invalid sheet JSON file.");
        return;
      }
      const data = (await res.json()) as { sheet: Sheet; sheets: SheetSummary[] };
      setSheets(data.sheets);
      setSheet(data.sheet);
      setExportOpen(false);
    } catch {
      alert("Could not read JSON file.");
    }
  };

  const importLegacy = async () => {
    if (!legacyRaw) return;
    try {
      const res = await fetch("/api/sheets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ importData: JSON.parse(legacyRaw) }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { sheet: Sheet; sheets: SheetSummary[] };
      setSheets(data.sheets);
      setSheet(data.sheet);
      localStorage.removeItem(LEGACY_STORAGE_KEY);
      setLegacyRaw(null);
      void refreshSummaries();
    } catch {
      setSaveState("Save failed");
    }
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="title-wrap">
          <div className="sheet-icon" aria-hidden="true" />
          <input
            type="text"
            className="sheet-title"
            value={sheet.title}
            aria-label="Sheet title"
            spellCheck={false}
            onChange={(e) => handleTitleChange(e.target.value)}
          />
          <span className={saveState === "Save failed" ? "save-status error" : "save-status"}>
            {saveState}
          </span>
        </div>

        <div className="toolbar">
          <button type="button" className="btn btn-primary" onClick={() => void handleAddRow(true)}>
            + Row
          </button>
          <button type="button" className="btn" onClick={() => void handleAddColumn()}>
            + Column
          </button>
          <button type="button" className="btn" onClick={() => void handleClearChecks()}>
            Clear
          </button>

          <div className="export-wrap" ref={exportWrapRef}>
            <button
              type="button"
              className="btn"
              aria-haspopup="menu"
              aria-expanded={exportOpen}
              onClick={() => setExportOpen((o) => !o)}
            >
              Export ▾
            </button>
            {exportOpen && (
              <div className="export-menu" role="menu">
                <button type="button" className="export-item" onClick={handleExportCsv}>
                  Download CSV (Excel)
                </button>
                <button type="button" className="export-item" onClick={handleExportJson}>
                  Download JSON Backup
                </button>
                <button type="button" className="export-item" onClick={() => void handleCopyTsv()}>
                  Copy for Excel (TSV)
                </button>
                <button
                  type="button"
                  className="export-item"
                  onClick={() => {
                    setExportOpen(false);
                    fileInputRef.current?.click();
                  }}
                >
                  Import JSON Sheet...
                </button>
              </div>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => void handleImportFile(e)}
            />
          </div>

          <button
            type="button"
            className="btn btn-icon"
            title={sheet.theme === "dark" ? "Light mode" : "Dark mode"}
            aria-label="Toggle theme"
            onClick={() => void handleToggleTheme()}
          >
            {sheet.theme === "dark" ? "☀" : "☾"}
          </button>
        </div>
      </header>

      {legacyRaw && (
        <div className="legacy-banner">
          <span>Found your previous browser sheet. Import it into the local SQLite database?</span>
          <div className="legacy-actions">
            <button type="button" className="btn btn-primary" onClick={() => void importLegacy()}>
              Import
            </button>
            <button type="button" className="btn" onClick={() => setLegacyRaw(null)}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="filter-bar">
        <input
          type="search"
          className="search-input"
          value={filterText}
          placeholder="Search business or task..."
          aria-label="Search rows"
          onChange={(e) => setFilterText(e.target.value)}
        />
        <div className="stats">
          {stats.named} {stats.named === 1 ? "item" : "items"} · {stats.checked} / {stats.total} checked
        </div>
      </div>

      <SheetGrid
        columns={sheet.columns}
        rows={filteredRows}
        indexById={indexById}
        filterText={filterText}
        onNameChange={handleNameChange}
        onToggleCheck={handleToggleCheck}
        onDeleteRow={(rowId) => void handleDeleteRow(rowId)}
        onColumnLabelChange={handleColumnLabelChange}
        onDeleteColumn={(colId, label) => void handleDeleteColumn(colId, label)}
        onRowKeyDown={handleRowKeyDown}
        inputRefs={inputRefs}
      />

      <footer className="sheet-tabs-bar">
        <nav className="sheet-tabs" aria-label="Sheet navigation">
          {sheets.map((s) => (
            <div key={s.id} className={s.id === sheet.id ? "sheet-tab active" : "sheet-tab"}>
              <button
                type="button"
                style={{ all: "unset", cursor: "pointer" }}
                aria-current={s.id === sheet.id ? "page" : undefined}
                onClick={() => void switchSheet(s.id)}
              >
                {s.title || "Untitled"}
              </button>
              {sheets.length > 1 && (
                <button
                  type="button"
                  className="tab-close"
                  aria-label={`Delete ${s.title}`}
                  onClick={() => void handleDeleteSheet(s.id, s.title)}
                >
                  ×
                </button>
              )}
            </div>
          ))}
          <button type="button" className="sheet-tab" onClick={() => void createNewSheet()}>
            + Sheet
          </button>
        </nav>

        <div className="hint">Enter / ↑↓ to move · Local SQLite · Ready for Telegram Mini App</div>
      </footer>
    </div>
  );
}
