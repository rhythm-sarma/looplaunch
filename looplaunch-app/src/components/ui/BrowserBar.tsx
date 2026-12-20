"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { paintBrowserBar } from "@/lib/theme";

/** Keeps a phone browser's own bar the colour of the page it's over, page after page. */
export function BrowserBar() {
  const pathname = usePathname();
  useEffect(paintBrowserBar, [pathname]);
  return null;
}
