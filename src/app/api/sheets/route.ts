import { NextResponse } from "next/server";
import { createSheet, listSheets } from "@/lib/db";
import { parseSheetImport } from "@/lib/export";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ sheets: listSheets() });
}

export async function POST(req: Request) {
  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  const payload = body.importData ? parseSheetImport(body.importData) : null;
  if (body.importData && !payload) {
    return NextResponse.json({ error: "Invalid import data" }, { status: 400 });
  }

  const title = typeof body.title === "string" ? body.title : undefined;
  const theme = body.theme === "light" ? "light" : body.theme === "dark" ? "dark" : undefined;
  const sheet = createSheet({ title, theme, payload: payload ?? undefined });

  return NextResponse.json({ sheet, sheets: listSheets() }, { status: 201 });
}
