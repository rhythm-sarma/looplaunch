/**
 * Downloads every week as one Excel file (content-sheet.ts). Browser only, and loaded on demand
 * from the analysis page, like the PDF.
 */

import { saveFile } from "@/lib/save-file";
import { buildContentWorkbook, XLSX_TYPE } from "./content-sheet";
import type { ContentWeek } from "./content-weeks";
import { downloadFileName } from "./file-name";

export async function downloadContentExcel(weeks: ContentWeek[], companyName: string): Promise<void> {
  const now = new Date();
  const label = weeks.length > 1 ? `${weeks.length} week plan` : "week plan";
  saveFile(await buildContentWorkbook(weeks, companyName, now), downloadFileName(companyName, label, now, "xlsx"), XLSX_TYPE);
}
