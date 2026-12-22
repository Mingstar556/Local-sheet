import { NextResponse } from "next/server";
import { addColumn, deleteColumn, updateColumn } from "@/lib/db";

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

  const column = addColumn(
    id,
    typeof body.label === "string" ? body.label : undefined,
    typeof body.id === "string" ? body.id : undefined
  );
  if (!column) {
    return NextResponse.json({ error: "Sheet not found" }, { status: 404 });
  }
  return NextResponse.json({ column }, { status: 201 });
}

export async function PATCH(req: Request, context: RouteContext) {
  const { id } = await context.params;
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (typeof body.colId !== "string" || typeof body.label !== "string") {
    return NextResponse.json({ error: "Missing colId or label" }, { status: 400 });
  }

  const updated = updateColumn(id, body.colId, body.label);
  if (!updated) {
    return NextResponse.json({ error: "Column not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request, context: RouteContext) {
  const { id } = await context.params;
  const { searchParams } = new URL(req.url);
  const colId = searchParams.get("colId")?.trim();
  if (!colId) {
    return NextResponse.json({ error: "Missing colId" }, { status: 400 });
  }

  const deleted = deleteColumn(id, colId);
  if (!deleted) {
    return NextResponse.json({ error: "Cannot delete the last column or column not found" }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
