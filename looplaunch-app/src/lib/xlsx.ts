/**
 * A small Excel (.xlsx) writer: tables with a coloured header that stays in view, wrapped text,
 * titled bands to stack groups of rows under each other, a small picture at the start of a row, and
 * drop-downs whose choices have colours. An .xlsx is a zip of XML files, and
 * jszip is already here for reading pitch decks, so this needs no spreadsheet library. Excel,
 * Google Sheets, Numbers and LibreOffice open the result.
 *
 * Every text is stored as text, never as a formula, so a script that starts with "=" stays words.
 */

import JSZip from "jszip";

export type Cell = string | number | undefined;

export interface Choice {
  label: string;
  /** Hex without "#" */
  fill: string;
  text: string;
}

export interface Column {
  header: string;
  /** In characters, the way Excel counts it */
  width: number;
  bold?: boolean;
  /** In the colour of the row's group */
  tinted?: boolean;
  /** A drop-down of these, each in its colours */
  choices?: Choice[];
}

/** 0 or 1, so neighbouring groups can be told apart */
export type Tint = 0 | 1;

export type Row =
  /** A group's title, across the whole table, with a little room above it */
  | { band: string; tint: Tint }
  /** `icon` names one of the workbook's pictures, shown in the first column */
  | { cells: Cell[]; tint: Tint; icon?: string };

export interface Picture {
  png: Uint8Array;
  /** For screen readers */
  alt: string;
}

export interface Sheet {
  name: string;
  columns: Column[];
  rows: Row[];
}

export interface WorkbookLook {
  headerFill: string;
  headerText: string;
  ink: string;
  line: string;
  tints: [Choice, Choice];
}

/** Excel's limit for one cell */
const MAX_CELL = 32_767;

const xml = (text: string) =>
  text
    // Characters XML can't hold (a stray control character would make Excel refuse the whole file)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** 0 → "A", 26 → "AA" */
export function columnName(index: number): string {
  let name = "";
  for (let i = index + 1; i > 0; i = Math.floor((i - 1) / 26)) name = String.fromCharCode(65 + ((i - 1) % 26)) + name;
  return name;
}

/** A sheet's name the way Excel allows it: 31 characters, none of []:*?/\ */
const sheetName = (name: string) => name.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31) || "Sheet";

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const DRAWING = "http://schemas.openxmlformats.org/drawingml/2006";

/** Cell styles, by their place in styles.xml */
const STYLE = { header: 1, text: 2, bold: 3, tint: [4, 5], band: [6, 7] } as const;

/** Excel measures pictures in EMU, 9525 to a pixel */
const EMU = 9525;
const ICON = 20;

function stylesXml(look: WorkbookLook, choices: Choice[]): string {
  const font = (color: string, bold = false, size = 11) => `<font>${bold ? "<b/>" : ""}<sz val="${size}"/><color rgb="FF${color}"/><name val="Calibri"/><family val="2"/></font>`;
  const fill = (color: string) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/><bgColor indexed="64"/></patternFill></fill>`;
  const side = (tag: string) => `<${tag} style="thin"><color rgb="FF${look.line}"/></${tag}>`;
  const xf = (fontId: number, fillId: number, borderId: number, vertical: string) =>
    `<xf numFmtId="0" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="${vertical}" wrapText="1"/></xf>`;
  return `${HEAD}<styleSheet xmlns="${MAIN}"><fonts count="7">${font(look.ink)}${font(look.headerText, true)}${font(look.ink, true)}${font(look.tints[0].text, true)}${font(look.tints[1].text, true)}${font(look.tints[0].text, true, 14)}${font(look.tints[1].text, true, 14)}</fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill(look.headerFill)}${fill(look.tints[0].fill)}${fill(look.tints[1].fill)}</fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${side("left")}${side("right")}${side("top")}${side("bottom")}<diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="8"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${xf(1, 2, 1, "center")}${xf(0, 0, 1, "top")}${xf(2, 0, 1, "top")}${xf(3, 3, 1, "top")}${xf(4, 4, 1, "top")}${xf(5, 3, 1, "center")}${xf(6, 4, 1, "center")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="${choices.length}">${choices
    .map((c) => `<dxf><font><b/><color rgb="FF${c.text}"/></font><fill><patternFill patternType="solid"><fgColor rgb="FF${c.fill}"/><bgColor rgb="FF${c.fill}"/></patternFill></fill></dxf>`)
    .join("")}</dxfs></styleSheet>`;
}

export async function buildWorkbook(sheets: Sheet[], look: WorkbookLook, info: { title: string; created: Date }, pictures: Record<string, Picture> = {}): Promise<Uint8Array> {
  const strings = new Map<string, number>();
  let used = 0;
  const str = (text: string) => {
    const t = text.replace(/\r\n?/g, "\n").slice(0, MAX_CELL);
    used++;
    if (!strings.has(t)) strings.set(t, strings.size);
    return strings.get(t)!;
  };
  const cellXml = (value: Cell, ref: string, style: number) =>
    value === undefined || value === "" ? `<c r="${ref}" s="${style}"/>` : typeof value === "number" ? `<c r="${ref}" s="${style}"><v>${value}</v></c>` : `<c r="${ref}" s="${style}" t="s"><v>${str(value)}</v></c>`;

  const choices: Choice[] = [];
  const names = sheets.map((s) => sheetName(s.name));
  const images = Object.keys(pictures);
  const bodies = sheets.map((sheet, si) => {
    const last = columnName(sheet.columns.length - 1);
    const rows = [`<row r="1" ht="24" customHeight="1">${sheet.columns.map((c, i) => cellXml(c.header, `${columnName(i)}1`, STYLE.header)).join("")}</row>`];
    const merges: string[] = [];
    const anchors: string[] = [];
    /** The rows of each group, for the drop-downs: "2:8" */
    const groups: [number, number][] = [];
    let r = 1;
    for (const row of sheet.rows) {
      r++;
      if ("band" in row) {
        // An empty row between two groups
        if (r > 2) rows.push(`<row r="${r++}" ht="14" customHeight="1"/>`);
        rows.push(`<row r="${r}" ht="30" customHeight="1">${sheet.columns.map((_, i) => cellXml(i === 0 ? row.band : undefined, `${columnName(i)}${r}`, STYLE.band[row.tint])).join("")}</row>`);
        merges.push(`A${r}:${last}${r}`);
        continue;
      }
      // No height on these rows: the app that opens the file fits each one to its text
      rows.push(`<row r="${r}">${sheet.columns.map((c, i) => cellXml(row.cells[i], `${columnName(i)}${r}`, c.tinted ? STYLE.tint[row.tint] : c.bold ? STYLE.bold : STYLE.text)).join("")}</row>`);
      const group = groups.at(-1);
      if (group && group[1] === r - 1) group[1] = r;
      else groups.push([r, r]);
      const image = row.icon ? images.indexOf(row.icon) : -1;
      if (image >= 0) {
        // In the middle of the first column (a column's width is about 7 pixels a character), level with the first line
        const left = Math.max(0, Math.round((sheet.columns[0].width * 7 + 5 - ICON) / 2));
        anchors.push(
          `<xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>${left * EMU}</xdr:colOff><xdr:row>${r - 1}</xdr:row><xdr:rowOff>${2 * EMU}</xdr:rowOff></xdr:from><xdr:ext cx="${ICON * EMU}" cy="${ICON * EMU}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${anchors.length + 2}" name="Icon ${anchors.length + 1}" descr="${xml(pictures[images[image]].alt)}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId${image + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${ICON * EMU}" cy="${ICON * EMU}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`
        );
      }
    }
    const end = r;
    const picks = sheet.columns.flatMap((c, i) => (c.choices && groups.length ? [{ range: groups.map(([from, to]) => `${columnName(i)}${from}:${columnName(i)}${to}`).join(" "), choices: c.choices }] : []));
    const colours = picks.map(
      ({ range, choices: list }) =>
        `<conditionalFormatting sqref="${range}">${list
          .map((c, i) => {
            choices.push(c);
            return `<cfRule type="cellIs" dxfId="${choices.length - 1}" priority="${i + 1}" operator="equal"><formula>"${xml(c.label)}"</formula></cfRule>`;
          })
          .join("")}</conditionalFormatting>`
    );
    const lists = picks.map(
      ({ range, choices: list }) => `<dataValidation type="list" allowBlank="1" showErrorMessage="0" sqref="${range}"><formula1>"${xml(list.map((c) => c.label).join(","))}"</formula1></dataValidation>`
    );
    const body = `${HEAD}<worksheet xmlns="${MAIN}" xmlns:r="${REL}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${last}${end}"/><sheetViews><sheetView showGridLines="0"${si === 0 ? ' tabSelected="1"' : ""} workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${sheet.columns
      .map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width}" customWidth="1"/>`)
      .join("")}</cols><sheetData>${rows.join("")}</sheetData>${merges.length ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>` : ""}${colours.join("")}${
      lists.length ? `<dataValidations count="${lists.length}">${lists.join("")}</dataValidations>` : ""
    }<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>${anchors.length ? '<drawing r:id="rId1"/>' : ""}</worksheet>`;
    return { body, anchors };
  });
  const drawn = bodies.flatMap(({ anchors }, i) => (anchors.length ? [i + 1] : []));

  const zip = new JSZip();
  const type = (part: string, kind: string) => `<Override PartName="${part}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${kind}+xml"/>`;
  zip.file(
    "[Content_Types].xml",
    `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>${type("/xl/workbook.xml", "sheet.main")}${sheets
      .map((_, i) => type(`/xl/worksheets/sheet${i + 1}.xml`, "worksheet"))
      .join("")}${drawn.map((n) => `<Override PartName="/xl/drawings/drawing${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`).join("")}${type("/xl/styles.xml", "styles")}${type("/xl/sharedStrings.xml", "sharedStrings")}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`
  );
  zip.file(
    "_rels/.rels",
    `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="${PACKAGE}/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`
  );
  zip.file(
    "docProps/core.xml",
    `${HEAD}<cp:coreProperties xmlns:cp="${PACKAGE}/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xml(info.title)}</dc:title><dc:creator>Loop Launch</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${info.created.toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`
  );
  zip.file(
    "xl/workbook.xml",
    `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="28800" windowHeight="16000"/></bookViews><sheets>${names
      .map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
      .join("")}</sheets><definedNames>${names.map((n, i) => `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${xml(n.replace(/'/g, "''"))}'!$1:$1</definedName>`).join("")}</definedNames></workbook>`
  );
  zip.file(
    "xl/_rels/workbook.xml.rels",
    `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${sheets
      .map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
      .join("")}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId${sheets.length + 2}" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`
  );
  bodies.forEach(({ body }, i) => zip.file(`xl/worksheets/sheet${i + 1}.xml`, body));
  for (const n of drawn) {
    zip.file(`xl/worksheets/_rels/sheet${n}.xml.rels`, `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${REL}/drawing" Target="../drawings/drawing${n}.xml"/></Relationships>`);
    zip.file(`xl/drawings/drawing${n}.xml`, `${HEAD}<xdr:wsDr xmlns:xdr="${DRAWING}/spreadsheetDrawing" xmlns:a="${DRAWING}/main" xmlns:r="${REL}">${bodies[n - 1].anchors.join("")}</xdr:wsDr>`);
    zip.file(
      `xl/drawings/_rels/drawing${n}.xml.rels`,
      `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${images.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/image" Target="../media/image${i + 1}.png"/>`).join("")}</Relationships>`
    );
  }
  if (drawn.length) images.forEach((key, i) => zip.file(`xl/media/image${i + 1}.png`, pictures[key].png));
  zip.file("xl/styles.xml", stylesXml(look, choices));
  zip.file("xl/sharedStrings.xml", `${HEAD}<sst xmlns="${MAIN}" count="${used}" uniqueCount="${strings.size}">${[...strings.keys()].map((t) => `<si><t xml:space="preserve">${xml(t)}</t></si>`).join("")}</sst>`);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
