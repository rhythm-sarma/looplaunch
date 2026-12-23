"use client";

import { useEffect, useRef } from "react";
import type { SheetProblem } from "@/lib/google-sheets";
import { toast, type ToastTone } from "@/lib/toast";

const NOTICES: Record<SheetProblem, { tone: ToastTone; title: string; description: string }> = {
  denied: { tone: "info", title: "No Google Sheet made", description: "You cancelled on Google's page, so nothing was added to your Drive." },
  permission: {
    tone: "error",
    title: "Google Drive access wasn't allowed",
    description: "Loop Launch needs it to make the sheet, and can't see your other files. Please try again and allow it.",
  },
  expired: { tone: "error", title: "That didn't finish", description: "It took too long or started in another tab. Please try again." },
  api_disabled: {
    tone: "error",
    title: "Google Sheets isn't switched on yet",
    description: "The Google Drive API needs turning on in Google Cloud for this app.",
  },
  unavailable: { tone: "info", title: "Google Sheets is coming soon", description: "For now, choose Excel: Google Sheets can open that file too." },
  error: { tone: "error", title: "Couldn't make the Google Sheet", description: "Please try again in a moment, or choose Excel." },
};

/** Back from Google without a sheet (?sheet=<why>, from /oauth/callback): say why, once, and tidy the address bar. */
export function useSheetNotice(problem: string | null) {
  const shown = useRef(false);
  useEffect(() => {
    if (!problem || shown.current) return;
    shown.current = true;
    const notice = NOTICES[problem as SheetProblem];
    if (notice) toast(notice.title, { description: notice.description, tone: notice.tone });
    const url = new URL(window.location.href);
    url.searchParams.delete("sheet");
    window.history.replaceState(null, "", url);
  }, [problem]);
}
