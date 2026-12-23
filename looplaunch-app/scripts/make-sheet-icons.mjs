/**
 * Draws the spreadsheet's day icons (the Strategy tab's own, in the colours of both kinds of week)
 * into src/lib/intelligence/day-icons.ts. Run it again when an icon or one of those colours changes:
 *
 *   npm run sheet:icons
 *
 * They're drawn ahead because the same workbook is made in the browser (Excel) and on the server
 * (Google Sheets), and only a browser can draw an SVG by itself. sharp comes with Next.js.
 */

import { writeFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { DAY_ICON } from "../src/components/intelligence/workspace/plan-look.ts";
import { ICON_COLOURS } from "../src/lib/intelligence/content-sheet.ts";

const SIZE = 96;

const draw = async (Icon, color) => {
  const svg = renderToStaticMarkup(createElement(Icon, { size: SIZE, color }));
  const png = await sharp(Buffer.from(svg)).png({ compressionLevel: 9, palette: true }).toBuffer();
  return png.toString("base64");
};

const lines = [];
for (const [kind, Icon] of Object.entries(DAY_ICON)) {
  const both = await Promise.all(ICON_COLOURS.map((color) => draw(Icon, color)));
  lines.push(`  ${kind}: [\n${both.map((png) => `    "${png}",`).join("\n")}\n  ],`);
}

const file = new URL("../src/lib/intelligence/day-icons.ts", import.meta.url);
writeFileSync(
  file,
  `/** The spreadsheet's day icons, as PNGs in base64: one for each kind of week. Made by scripts/make-sheet-icons.mjs, so don't edit by hand. */

import type { DayKind } from "./day-kind";

export const DAY_ICON_PNG: Record<DayKind, [string, string]> = {
${lines.join("\n")}
};
`
);
console.log(`Drew ${lines.length * ICON_COLOURS.length} icons into ${file.pathname}`);
