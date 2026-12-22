"use client";

import React, { memo } from "react";
import type { SheetColumn, SheetRow } from "@/lib/types";

interface SheetGridProps {
  columns: SheetColumn[];
  rows: SheetRow[];
  indexById: Map<string, number>;
  filterText: string;
  onNameChange: (rowId: string, name: string) => void;
  onToggleCheck: (rowId: string, colId: string, checked: boolean) => void;
  onDeleteRow: (rowId: string) => void;
  onColumnLabelChange: (colId: string, label: string) => void;
  onDeleteColumn: (colId: string, label: string) => void;
  onRowKeyDown: (e: React.KeyboardEvent<HTMLInputElement>, visibleIndex: number) => void;
  inputRefs: React.MutableRefObject<Map<string, HTMLInputElement>>;
}

interface RowItemProps {
  row: SheetRow;
  displayNum: number;
  visibleIndex: number;
  columns: SheetColumn[];
  onNameChange: (rowId: string, name: string) => void;
  onToggleCheck: (rowId: string, colId: string, checked: boolean) => void;
  onDeleteRow: (rowId: string) => void;
  onRowKeyDown: (e: React.KeyboardEvent<HTMLInputElement>, visibleIndex: number) => void;
  inputRefs: React.MutableRefObject<Map<string, HTMLInputElement>>;
}

const SheetRowItem = memo(function SheetRowItem({
  row,
  displayNum,
  visibleIndex,
  columns,
  onNameChange,
  onToggleCheck,
  onDeleteRow,
  onRowKeyDown,
  inputRefs,
}: RowItemProps) {
  let doneCount = 0;
  for (const col of columns) {
    if (row.checks[col.id]) doneCount++;
  }
  const allDone = columns.length > 0 && doneCount === columns.length;

  return (
    <tr className={allDone ? "row-all-done" : undefined}>
      <td className="col-num">{displayNum}</td>
      <td className="col-name">
        <input
          ref={(el) => {
            if (el) inputRefs.current.set(row.id, el);
            else inputRefs.current.delete(row.id);
          }}
          type="text"
          className="name-input"
          value={row.name}
          placeholder="Business or task..."
          aria-label={`Row ${displayNum} name`}
          onChange={(e) => onNameChange(row.id, e.target.value)}
          onKeyDown={(e) => onRowKeyDown(e, visibleIndex)}
        />
      </td>
      {columns.map((col) => {
        const checked = Boolean(row.checks[col.id]);
        return (
          <td
            key={col.id}
            className={checked ? "check-cell checked" : "check-cell"}
            onClick={() => onToggleCheck(row.id, col.id, !checked)}
          >
            <input
              type="checkbox"
              className="check-box"
              checked={checked}
              aria-label={`${row.name || `Row ${displayNum}`} - ${col.label}`}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => onToggleCheck(row.id, col.id, e.target.checked)}
            />
          </td>
        );
      })}
      <td className="col-count">
        {doneCount}/{columns.length}
      </td>
      <td className="col-del">
        <button
          type="button"
          className="row-del-btn"
          title="Delete row"
          aria-label={`Delete row ${displayNum}`}
          onClick={() => onDeleteRow(row.id)}
        >
          ×
        </button>
      </td>
    </tr>
  );
});

export function SheetGrid({
  columns,
  rows,
  indexById,
  filterText,
  onNameChange,
  onToggleCheck,
  onDeleteRow,
  onColumnLabelChange,
  onDeleteColumn,
  onRowKeyDown,
  inputRefs,
}: SheetGridProps) {
  return (
    <main className="sheet-container">
      <table className="sheet-table">
        <thead>
          <tr>
            <th className="col-num">#</th>
            <th className="col-name">Business / Task</th>
            {columns.map((col) => (
              <th key={col.id} className="col-check">
                <div className="col-header-wrap">
                  <input
                    type="text"
                    className="col-title-input"
                    value={col.label}
                    aria-label="Column label"
                    onChange={(e) => onColumnLabelChange(col.id, e.target.value)}
                  />
                  {columns.length > 1 && (
                    <button
                      type="button"
                      className="col-remove-btn"
                      title={`Remove "${col.label}"`}
                      aria-label={`Remove ${col.label}`}
                      onClick={() => onDeleteColumn(col.id, col.label)}
                    >
                      ×
                    </button>
                  )}
                </div>
              </th>
            ))}
            <th className="col-count">Done</th>
            <th className="col-del" aria-label="Row actions" />
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr className="empty-state">
              <td colSpan={columns.length + 4}>
                {filterText ? "No matching rows." : "No rows yet. Click '+ Row' to start."}
              </td>
            </tr>
          ) : (
            rows.map((row, visibleIndex) => (
              <SheetRowItem
                key={row.id}
                row={row}
                displayNum={(indexById.get(row.id) ?? visibleIndex) + 1}
                visibleIndex={visibleIndex}
                columns={columns}
                onNameChange={onNameChange}
                onToggleCheck={onToggleCheck}
                onDeleteRow={onDeleteRow}
                onRowKeyDown={onRowKeyDown}
                inputRefs={inputRefs}
              />
            ))
          )}
        </tbody>
      </table>
    </main>
  );
}
