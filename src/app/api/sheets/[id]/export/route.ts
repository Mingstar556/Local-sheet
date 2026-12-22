import { NextResponse } from "next/server";
import { getSheet } from "@/lib/db";
import { sanitizeFilename, sheetToCsv, sheetToJson, sheetToTsv } from "@/lib/export";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(req: Request, context: RouteContext) {
  const { id } = await context.params;
  const sheet = getSheet(id);
  if (!sheet) {
    return NextResponse.json({ error: "Sheet not found" }, { status: 404 });
  }

  const format = new URL(req.url).searchParams.get("format") || "csv";
  const filename = sanitizeFilename(sheet.title);

  if (format === "json") {
    return new NextResponse(sheetToJson(sheet), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}.json"`,
      },
    });
  }

  if (format === "tsv") {
    return new NextResponse(sheetToTsv(sheet), {
      headers: {
        "Content-Type": "text/tab-separated-values; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}.tsv"`,
      },
    });
  }

  return new NextResponse(sheetToCsv(sheet), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}.csv"`,
    },
  });
}
