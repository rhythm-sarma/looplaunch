/**
 * Downloads every week as one Excel file (content-sheet.ts). Browser only, and loaded on demand
 * from the analysis page, like the PDF.
 */

import { DAY_ICON } from "@/components/intelligence/workspace/plan-look";
import { iconPng } from "@/lib/icon-png";
import { saveFile } from "@/lib/save-file";
import { buildContentWorkbook, ICON_COLOURS, type DayIcons } from "./content-sheet";
import type { ContentWeek } from "./content-weeks";
import type { DayKind } from "./day-kind";
import { downloadFileName } from "./file-name";

/** The days' icons as pictures. A browser that can't draw them still gets its file, just without them. */
async function dayIcons(): Promise<DayIcons> {
  try {
    const kinds = Object.keys(DAY_ICON) as DayKind[];
    return Object.fromEntries(await Promise.all(kinds.map(async (kind) => [kind, await Promise.all(ICON_COLOURS.map((colour) => iconPng(DAY_ICON[kind], colour)))])));
  } catch (err) {
    console.warn("[Excel] No icons:", err);
    return {};
  }
}

export async function downloadContentExcel(weeks: ContentWeek[], companyName: string): Promise<void> {
  const now = new Date();
  const label = weeks.length > 1 ? `${weeks.length} week plan` : "week plan";
  saveFile(await buildContentWorkbook(weeks, companyName, now, await dayIcons()), downloadFileName(companyName, label, now, "xlsx"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
}
