# Local Sheet

Minimal Excel-like sheet for tracking business names and to-do checklists, built with Next.js, React, and local SQLite (`node:sqlite`). Designed to work standalone in a browser and later inside a Telegram Mini App.

## Features

- **Minimal Excel-like grid**: editable business/task names, custom checkbox columns, row `Done` counts, sticky headers & name column.
- **Fast edits**: `React.memo` rows, optimistic UI updates, debounced batch sync to SQLite.
- **Multi-sheet navigation**: Excel-style bottom tabs to create, switch, and delete sheets.
- **Local SQLite database**: persisted automatically in `data/local-sheet.db` (WAL mode, zero native addon installs on Node 24+).
- **Export & Import**: Download CSV (UTF-8 BOM for Excel), JSON backup, Copy TSV for direct Excel paste, and JSON sheet import.
- **Telegram Mini App ready**: loads the optional Telegram WebApp bridge, respects safe-area insets, calls `ready()`/`expand()`, and triggers light haptics on checkbox toggles.
- **Legacy migration**: automatically detects old `local_check_sheet_v1` browser storage and offers one-click import into SQLite.

## Run locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

## Build & test

```bash
npm test
npm run typecheck
npm run build
npm start
```

## Notes

- Requires Node.js 24+ (for built-in `node:sqlite`).
- Database file `data/local-sheet.db` is git-ignored so your local notes stay private.
