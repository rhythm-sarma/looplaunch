"use client";

import { useSyncExternalStore } from "react";

/**
 * The analysis menu's two shapes. From WIDE up it's a sidebar that sits beside the page, closed
 * when the page opens; ☰ slides it in from the left and closes it again. Below WIDE there isn't
 * room for that, so ☰ slides it over the page instead.
 */
export const WIDE_QUERY = "(min-width: 1280px)";
export const SIDEBAR_WIDTH = 272;

const listeners = new Set<() => void>();
// Open or closed for as long as this tab keeps the app loaded; every fresh page load starts closed.
let current = false;

const readDocked = () => current;

function subscribeDocked(onChange: () => void) {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

function setDocked(docked: boolean) {
  current = docked;
  listeners.forEach((l) => l());
}

/** Whether the sidebar is open on wide screens. Closed until ☰ opens it. */
export function useMenuDocked(): [boolean, (docked: boolean) => void] {
  const docked = useSyncExternalStore(subscribeDocked, readDocked, () => false);
  return [docked, setDocked];
}

function subscribeWide(onChange: () => void) {
  const query = window.matchMedia(WIDE_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** True on screens wide enough for the sidebar. */
export function useIsWide(): boolean {
  return useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE_QUERY).matches, () => false);
}
