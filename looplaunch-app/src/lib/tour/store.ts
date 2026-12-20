"use client";

import { useSyncExternalStore } from "react";
import type { User } from "@supabase/supabase-js";
import { createSupabaseBrowserClient } from "@/lib/auth/supabase-browser";

/** Home, and an open plan: each has its own tour, shown once to every account. */
export type TourId = "home" | "plan";

// ─── Which tour this page has ───

let start: (() => void) | null = null;
/** "Take the tour" was pressed on a page without one: Home starts its own as it opens. */
let asked = false;
const listeners = new Set<() => void>();

export function offerTour(run: () => void) {
  start = run;
  listeners.forEach((l) => l());
  return () => {
    if (start !== run) return;
    start = null;
    listeners.forEach((l) => l());
  };
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** True when the page on screen has a tour ready to run. */
export const useTourHere = () => useSyncExternalStore(subscribe, () => start !== null, () => false);

/** Runs this page's tour, or asks for Home's. False means: go to Home for it. */
export function takeTour(): boolean {
  if (start) {
    start();
    return true;
  }
  asked = true;
  return false;
}

export function tourAsked(): boolean {
  const was = asked;
  asked = false;
  return was;
}

// ─── Seen once, on every device ───

const keyOf = (userId: string, id: TourId) => `tour-seen:${id}:${userId}`;

/** Saved with the account (so a new phone doesn't start over) and in this browser (so it's known at once). */
export function tourSeen(user: User, id: TourId): boolean {
  if ((user.user_metadata?.tours as Partial<Record<TourId, string>> | undefined)?.[id]) return true;
  try {
    return localStorage.getItem(keyOf(user.id, id)) !== null;
  } catch {
    return false;
  }
}

export function markTourSeen(user: User, id: TourId) {
  if (tourSeen(user, id)) return;
  const now = new Date().toISOString();
  try {
    localStorage.setItem(keyOf(user.id, id), now);
  } catch {
    // Storage can be blocked: the account below still remembers
  }
  createSupabaseBrowserClient()
    .auth.updateUser({ data: { tours: { ...(user.user_metadata?.tours as object | undefined), [id]: now } } })
    .catch(() => {});
}
