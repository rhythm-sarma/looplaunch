/**
 * The waitlist and its leaderboard, on the Supabase `waitlist` table (migrations 006, 008, 009, 010 and 011).
 * In local development without Supabase an in-memory list stands in, so the page still works.
 *
 * A row is on the board once it has a first name and a time: fastest first, equal times in the
 * order they were set. Each person (email) gets one go: only their first time is ever saved.
 */

import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { sharedCache } from "@/lib/cache/shared-cache";
import { getSupabase } from "@/lib/db/supabase";
import type { Board, BoardEntry } from "./types";
import type { WaitlistDetails } from "./details";

export const BOARD_SIZE = 10;
// The board is read on every page view and only changes when someone joins, which clears it here.
// The minute is for changes made in the Supabase dashboard.
const BOARD_CACHE_MS = 60_000;

/** The game columns aren't in the database yet: migration 008 hasn't been run. */
export class BoardNotSetUpError extends Error {}

/** Someone new to the waitlist sent no role or brand link (the form asks for both). */
export class MissingDetailsError extends Error {}

interface WaitlistRow {
  id: string;
  first_name: string | null;
  best_time_ms: number | null;
  best_time_at: string | null;
}

interface NewRow {
  email: string;
  first_name: string;
  best_time_ms: number | null;
  best_time_at: string | null;
  consented_at: string;
  source: string | null;
  user_agent: string | null;
  role: string | null;
  brand_link: string | null;
  brand_platform: string | null;
  industry: string | null;
  whatsapp: string | null;
}

export interface WaitlistStore {
  find(email: string): Promise<WaitlistRow | null>;
  /** Null when the email is already there (joined a moment ago from another tab). */
  insert(row: NewRow): Promise<WaitlistRow | null>;
  /** Gives a row from before the game (no name yet) its first name. */
  claimName(id: string, firstName: string, at: string): Promise<void>;
  /** Fills in a role and brand link the row doesn't have yet; what's already there is kept. */
  fillDetails(id: string, details: WaitlistDetails): Promise<void>;
  /** Fills in an industry the row doesn't have yet. */
  fillIndustry(id: string, industry: string): Promise<void>;
  /** Fills in a WhatsApp number the row doesn't have yet. */
  fillWhatsapp(id: string, whatsapp: string): Promise<void>;
  /** Saves the time only if the row has none yet (one go per person); true when it did. */
  saveFirstTime(id: string, timeMs: number, at: string): Promise<boolean>;
  board(): Promise<Board>;
  /** Where a best time set at `at` stands, 1 for the fastest. */
  rank(timeMs: number, at: string): Promise<number>;
}

const ROW = "id, first_name, best_time_ms, best_time_at";
// Missing column, table or view: what Supabase answers before migration 008.
const NOT_SET_UP = new Set(["PGRST204", "PGRST205", "42703", "42P01"]);

function check<T>(result: { data: T; error: PostgrestError | null }, what: string): T {
  if (result.error) {
    if (NOT_SET_UP.has(result.error.code)) throw new BoardNotSetUpError(result.error.message);
    throw new Error(`${what}: ${result.error.message}`);
  }
  return result.data;
}

function toEntry(row: WaitlistRow): BoardEntry {
  return { id: row.id, name: row.first_name ?? "", timeMs: row.best_time_ms ?? 0 };
}

// Migration 009 adds role, brand_link and brand_platform, 010 adds industry and 011 whatsapp. Until each is run,
// rows are saved without those columns (with a warning) rather than failing, so deploying first
// loses nothing else.
const OPTIONAL_COLUMNS = [
  { columns: ["role", "brand_link", "brand_platform"], what: "role and brand link", migration: "009_waitlist_details_and_logins.sql" },
  { columns: ["industry"], what: "industry", migration: "010_waitlist_industry.sql" },
  { columns: ["whatsapp"], what: "WhatsApp number", migration: "011_waitlist_whatsapp.sql" },
] as const;
type OptionalColumns = (typeof OPTIONAL_COLUMNS)[number];

/** The group of not-yet-migrated columns a Supabase error is about, if it's about one. */
function missingColumns(error: PostgrestError | null): OptionalColumns | null {
  if (!error || !NOT_SET_UP.has(error.code)) return null;
  return OPTIONAL_COLUMNS.find((group) => group.columns.some((c) => error.message.includes(c))) ?? null;
}
const warned = new Set<string>();
function warnMissing(group: OptionalColumns) {
  if (warned.has(group.migration)) return;
  warned.add(group.migration);
  console.warn(`[Waitlist] Saving without ${group.what}: run supabase/migrations/${group.migration}.`);
}
const DETAILS_GROUP = OPTIONAL_COLUMNS[0];
const INDUSTRY_GROUP = OPTIONAL_COLUMNS[1];
const WHATSAPP_GROUP = OPTIONAL_COLUMNS[2];

export function supabaseStore(db: SupabaseClient): WaitlistStore {
  const waitlist = () => db.from("waitlist");
  const onBoard = () => waitlist().select("id", { count: "exact", head: true }).not("first_name", "is", null);

  return {
    async find(email) {
      return check(await waitlist().select(ROW).eq("email", email).maybeSingle(), "find") as WaitlistRow | null;
    },
    async insert(row) {
      let toSave: Record<string, unknown> = { ...row };
      let result = await waitlist().insert(toSave).select(ROW).single();
      // Each retry drops one group of missing columns; there are only so many groups.
      for (let retries = 0; retries < OPTIONAL_COLUMNS.length; retries++) {
        const missing = missingColumns(result.error);
        if (!missing) break;
        warnMissing(missing);
        const dropped: readonly string[] = missing.columns;
        toSave = Object.fromEntries(Object.entries(toSave).filter(([column]) => !dropped.includes(column)));
        result = await waitlist().insert(toSave).select(ROW).single();
      }
      // 23505 = unique violation: the email is already on the list.
      if (result.error?.code === "23505") return null;
      return check(result, "insert") as WaitlistRow;
    },
    async claimName(id, firstName, at) {
      check(
        await waitlist().update({ first_name: firstName, consented_at: at }).eq("id", id).is("first_name", null),
        "name"
      );
    },
    async fillDetails(id, details) {
      // Each one only where it's empty, so someone who knows an email can't rewrite another person's.
      const [role, brand] = await Promise.all([
        waitlist().update({ role: details.role }).eq("id", id).is("role", null),
        waitlist()
          .update({ brand_link: details.brandLink, brand_platform: details.brandPlatform })
          .eq("id", id)
          .is("brand_link", null),
      ]);
      for (const result of [role, brand]) {
        if (missingColumns(result.error) === DETAILS_GROUP) return warnMissing(DETAILS_GROUP);
        check(result, "details");
      }
    },
    async fillIndustry(id, industry) {
      const result = await waitlist().update({ industry }).eq("id", id).is("industry", null);
      if (missingColumns(result.error) === INDUSTRY_GROUP) return warnMissing(INDUSTRY_GROUP);
      check(result, "industry");
    },
    async fillWhatsapp(id, whatsapp) {
      const result = await waitlist().update({ whatsapp }).eq("id", id).is("whatsapp", null);
      if (missingColumns(result.error) === WHATSAPP_GROUP) return warnMissing(WHATSAPP_GROUP);
      check(result, "whatsapp");
    },
    async saveFirstTime(id, timeMs, at) {
      const result = await waitlist()
        .update({ best_time_ms: timeMs, best_time_at: at })
        .eq("id", id)
        .is("best_time_ms", null)
        .select("id");
      return (check(result, "best time") ?? []).length > 0;
    },
    async board() {
      const [top, counts] = await Promise.all([
        waitlist()
          .select(ROW)
          .not("best_time_ms", "is", null)
          .not("first_name", "is", null)
          .order("best_time_ms", { ascending: true })
          .order("best_time_at", { ascending: true })
          .limit(BOARD_SIZE),
        db
          .from("waitlist_time_counts")
          .select("time_ms, players")
          .order("time_ms", { ascending: true }),
      ]);
      const rows = (check(top, "board") ?? []) as WaitlistRow[];
      const buckets = ((check(counts, "counts") ?? []) as { time_ms: number; players: number }[]).map(
        (c): [number, number] => [c.time_ms, c.players]
      );
      return {
        top: rows.map(toEntry),
        counts: buckets,
        total: buckets.reduce((sum, [, players]) => sum + players, 0),
      };
    },
    async rank(timeMs, at) {
      const [faster, earlier] = await Promise.all([
        onBoard().lt("best_time_ms", timeMs),
        onBoard().eq("best_time_ms", timeMs).lt("best_time_at", at),
      ]);
      check(faster, "rank");
      check(earlier, "rank");
      return (faster.count ?? 0) + (earlier.count ?? 0) + 1;
    },
  };
}

type MemoryRow = WaitlistRow & NewRow;
const globalForWaitlist = globalThis as unknown as { __waitlistMemory?: Map<string, MemoryRow> };

/** The waitlist kept in memory, for local development without Supabase and for tests. */
export function createMemoryStore(rows = new Map<string, MemoryRow>()): WaitlistStore {
  const byId = (id: string) => [...rows.values()].find((row) => row.id === id);
  const ranked = () =>
    [...rows.values()]
      .filter((row) => row.first_name && row.best_time_ms !== null)
      .sort((a, b) => a.best_time_ms! - b.best_time_ms! || a.best_time_at!.localeCompare(b.best_time_at!));

  return {
    async find(email) {
      return rows.get(email) ?? null;
    },
    async insert(row) {
      if (rows.has(row.email)) return null;
      const saved = { ...row, id: crypto.randomUUID() };
      rows.set(row.email, saved);
      return saved;
    },
    async claimName(id, firstName, at) {
      const row = byId(id);
      if (row && !row.first_name) Object.assign(row, { first_name: firstName, consented_at: at });
    },
    async fillDetails(id, details) {
      const row = byId(id);
      if (!row) return;
      if (!row.role) row.role = details.role;
      if (!row.brand_link) Object.assign(row, { brand_link: details.brandLink, brand_platform: details.brandPlatform });
    },
    async fillIndustry(id, industry) {
      const row = byId(id);
      if (row && !row.industry) row.industry = industry;
    },
    async fillWhatsapp(id, whatsapp) {
      const row = byId(id);
      if (row && !row.whatsapp) row.whatsapp = whatsapp;
    },
    async saveFirstTime(id, timeMs, at) {
      const row = byId(id);
      if (!row || row.best_time_ms !== null) return false;
      Object.assign(row, { best_time_ms: timeMs, best_time_at: at });
      return true;
    },
    async board() {
      const all = ranked();
      const counts = new Map<number, number>();
      for (const row of all) counts.set(row.best_time_ms!, (counts.get(row.best_time_ms!) ?? 0) + 1);
      return { top: all.slice(0, BOARD_SIZE).map(toEntry), counts: [...counts], total: all.length };
    },
    async rank(timeMs, at) {
      const ahead = ranked().filter((r) => r.best_time_ms! < timeMs || (r.best_time_ms === timeMs && r.best_time_at! < at));
      return ahead.length + 1;
    },
  };
}

/** Supabase when it's configured; the in-memory list only outside production; otherwise null. */
export function waitlistStore(): WaitlistStore | null {
  const db = getSupabase();
  if (db) return supabaseStore(db);
  if (process.env.NODE_ENV === "production") return null;
  return createMemoryStore((globalForWaitlist.__waitlistMemory ??= new Map()));
}

const boards = sharedCache<Board>("waitlist-board", { ttlMs: BOARD_CACHE_MS });

export function readBoard(store: WaitlistStore): Promise<Board> {
  return boards.read("board", () => store.board());
}

export interface JoinInput {
  email: string;
  firstName: string;
  /** A replayed run's time, or null for someone who skipped the game. */
  timeMs: number | null;
  source: string | null;
  userAgent: string | null;
  /** Role and brand link. Required to join; optional for someone already on the list saving a time. */
  details?: WaitlistDetails | null;
  /** The industry they picked, if any. */
  industry?: string | null;
  /** Their WhatsApp number ("+919876543210"), if they gave one. */
  whatsapp?: string | null;
}

export interface JoinResult {
  entryId: string;
  alreadyJoined: boolean;
  firstName: string;
  bestMs: number | null;
  previousBestMs: number | null;
  improved: boolean;
  rank: number | null;
  board: Board;
}

/**
 * Adds someone to the waitlist, or finds them if they're already on it, and saves their time if
 * they have none yet (one go per person).
 * Someone who joined before keeps the first name they joined with, so a stranger who knows an email
 * can't rename that person on the board.
 */
export async function joinWaitlist(store: WaitlistStore, input: JoinInput): Promise<JoinResult> {
  const now = new Date().toISOString();
  let row = await store.find(input.email);
  let alreadyJoined = row !== null;
  let improved = false;
  let previousBestMs = row?.best_time_ms ?? null;

  if (!row) {
    if (!input.details) throw new MissingDetailsError("A new waitlist entry needs a role and a brand link.");
    row = await store.insert({
      email: input.email,
      first_name: input.firstName,
      best_time_ms: input.timeMs,
      best_time_at: input.timeMs === null ? null : now,
      consented_at: now,
      source: input.source,
      user_agent: input.userAgent,
      role: input.details.role,
      brand_link: input.details.brandLink,
      brand_platform: input.details.brandPlatform,
      industry: input.industry ?? null,
      whatsapp: input.whatsapp || null,
    });
    if (row) {
      improved = input.timeMs !== null;
    } else {
      alreadyJoined = true;
      row = await store.find(input.email);
      if (!row) throw new Error("join: the waitlist row disappeared");
      previousBestMs = row.best_time_ms;
    }
  }

  if (alreadyJoined) {
    // Each fills in a different column, so they go together instead of waiting for one another.
    const { id, first_name: name } = row;
    const [savedTime] = await Promise.all([
      input.timeMs !== null && store.saveFirstTime(id, input.timeMs, now),
      input.details && store.fillDetails(id, input.details),
      input.industry && store.fillIndustry(id, input.industry),
      input.whatsapp && store.fillWhatsapp(id, input.whatsapp),
      !name && store.claimName(id, input.firstName, now),
    ]);
    if (!name) row = { ...row, first_name: input.firstName };
    if (savedTime) {
      improved = true;
      row = { ...row, best_time_ms: input.timeMs, best_time_at: now };
    }
  }

  boards.drop("board");
  const best = row.best_time_ms;
  const bestAt = row.best_time_at;
  const [board, rank] = await Promise.all([
    readBoard(store),
    best !== null && bestAt ? store.rank(best, bestAt) : Promise.resolve(null),
  ]);
  return {
    entryId: row.id,
    alreadyJoined,
    firstName: row.first_name ?? input.firstName,
    bestMs: best,
    previousBestMs,
    improved,
    rank,
    board,
  };
}
