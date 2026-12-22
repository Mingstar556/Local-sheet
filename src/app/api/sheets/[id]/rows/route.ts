import { NextResponse } from "next/server";
import { addRow, deleteRow, updateRows } from "@/lib/db";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(req: Request, context: RouteContext) {
  const { id } = await context.params;
  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  const row = addRow(
    id,
    typeof body.name === "string" ? body.name : "",
    typeof body.id === "string" ? body.id : undefined
  );
  if (!row) {
    return NextResponse.json({ error: "Sheet not found" }, { status: 404 });
  }
  return NextResponse.json({ row }, { status: 201 });
}

export async function PATCH(req: Request, context: RouteContext) {
  const { id } = await context.params;
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const rawUpdates = Array.isArray(body.updates) ? body.updates : [body];
  const updates = rawUpdates
    .filter((u): u is Record<string, unknown> => Boolean(u) && typeof u === "object" && typeof (u as Record<string, unknown>).id === "string")
    .map((u) => ({
      id: String(u.id),
      name: typeof u.name === "string" ? u.name : undefined,
      checks: u.checks && typeof u.checks === "object" ? (u.checks as Record<string, boolean>) : undefined,
    }));

  if (updates.length === 0) {
    return NextResponse.json({ error: "No valid row updates" }, { status: 400 });
  }

  const changed = updateRows(id, updates);
  return NextResponse.json({ ok: true, changed });
}

export async function DELETE(req: Request, context: RouteContext) {
  const { id } = await context.params;
  const { searchParams } = new URL(req.url);
  const rowId = searchParams.get("rowId")?.trim();
  if (!rowId) {
    return NextResponse.json({ error: "Missing rowId" }, { status: 400 });
  }

  const deleted = deleteRow(id, rowId);
  if (!deleted) {
    return NextResponse.json({ error: "Row not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
