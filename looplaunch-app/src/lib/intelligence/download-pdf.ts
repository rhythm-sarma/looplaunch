/**
 * Downloads one Loopy answer as a PDF (see analysis-pdf.ts). Browser only, and loaded on demand
 * from the analysis page so pdf-lib and the fonts cost nothing until someone asks for a PDF.
 */

import { saveFile } from "@/lib/save-file";
import { analysisPdfFileName, buildAnalysisPdf, type AnalysisPdfInput } from "./analysis-pdf";

const ASSETS = {
  regular: "/fonts/pdf/Geist-Regular.ttf",
  semibold: "/fonts/pdf/Geist-SemiBold.ttf",
  logo: "/logo.png",
};

async function fetchBytes(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Couldn't load ${url} (${res.status})`);
  return res.arrayBuffer();
}

/** Builds the PDF and saves it as a file; `label` names it ("7-day strategy", "answer"). */
export async function downloadAnalysisPdf(input: AnalysisPdfInput, label: string): Promise<void> {
  const [regular, semibold, logo] = await Promise.all([
    fetchBytes(ASSETS.regular),
    fetchBytes(ASSETS.semibold),
    fetchBytes(ASSETS.logo).catch(() => undefined),
  ]);
  const bytes = await buildAnalysisPdf(input, { regular, semibold, logo });
  saveFile(bytes, analysisPdfFileName(input.companyName, label, input.createdAt), "application/pdf");
}
