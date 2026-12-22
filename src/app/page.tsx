import { getSheet, listSheets } from "@/lib/db";
import { SheetApp } from "@/components/SheetApp";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const sheets = listSheets();
  const activeSheet = getSheet(sheets[0].id);

  if (!activeSheet) {
    return null;
  }

  return <SheetApp initialSheets={sheets} initialSheet={activeSheet} />;
}
