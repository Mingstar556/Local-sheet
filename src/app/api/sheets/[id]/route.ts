import { NextResponse } from "next/server";
import { clearSheetChecks, deleteSheet, getSheet, listSheets, updateSheetMeta } from "@/lib/db";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_req: Request, context: RouteContext) {
  const { id } = await context.params;
  const sheet = getSheet(id);
  if (!sheet) {
    return NextResponse.json({ error: "Sheet not found" }, { status: 404 });
  }
  return NextResponse.json({ sheet });
}

export async function PATCH(req: Request, context: RouteContext) {
  const { id } = await context.params;
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (body.clearChecks === true) {
    const cleared = clearSheetChecks(id);
    if (!cleared) {
      return NextResponse.json({ error: "Sheet not found" }, { status: 404 });
    }
    return NextResponse.json({ sheet: getSheet(id) });
  }

  const updated = updateSheetMeta(id, {
    title: typeof body.title === "string" ? body.title : undefined,
    theme: body.theme === "light" ? "light" : body.theme === "dark" ? "dark" : undefined,
  });

  if (!updated) {
    return NextResponse.json({ error: "Sheet not found" }, { status: 404 });
  }

  return NextResponse.json({ sheet: updated });
}

export async function DELETE(_req: Request, context: RouteContext) {
  const { id } = await context.params;
  const deleted = deleteSheet(id);
  if (!deleted) {
    return NextResponse.json({ error: "Cannot delete the last sheet or sheet not found" }, { status: 400 });
  }
  return NextResponse.json({ sheets: listSheets() });
}
