/**
 * Provider result cache. SerpApi and Tavily results are kept in Supabase (`research_cache`,
 * migration 007) and in memory, keyed by provider + operation + exact parameters, so
 * analysing the same market again reuses them instead of spending search credits.
 *
 * An analysis starts many searches at the same moment. Their lookups go to the database as one
 * query and their results are saved together a moment later, instead of one query per search.
 *
 * Results keep the time they were fetched, so cached data is never shown as new.
 * Without the table (migration not run yet) it quietly falls back to memory only.
 */

import { createHash } from "node:crypto";
import { getSupabase } from "@/lib/db/supabase";

const TABLE = "research_cache";

export interface CachedValue<T> {
  value: T;
  /** When the provider returned this data */
  fetchedAt: string;
}

export interface ResearchCache {
  get<T>(key: string): Promise<CachedValue<T> | null>;
  /** `meta` describes the entry in the database; memory-only writes can pass null. */
  set<T>(key: string, meta: { provider: string; operation: string; params: Record<string, unknown> } | null, value: T, ttlHours: number): Promise<CachedValue<T>>;
}

function sortedKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedKeys);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((k) => [k, sortedKeys((value as Record<string, unknown>)[k])])
    );
  }
  return value;
}

export function cacheKey(provider: string, operation: string, params: Record<string, unknown>): string {
  return createHash("sha256").update(JSON.stringify([provider, operation, sortedKeys(params)])).digest("hex");
}

/** In-memory only: used by tests, and as the first layer of the shared cache. */
export function createMemoryCache(now: () => number = Date.now): ResearchCache {
  const store = new Map<string, CachedValue<unknown> & { expiresAt: number }>();
  return {
    async get<T>(key: string) {
      const hit = store.get(key);
      if (!hit) return null;
      if (hit.expiresAt <= now()) {
        store.delete(key);
        return null;
      }
      return { value: hit.value as T, fetchedAt: hit.fetchedAt };
    },
    async set<T>(key: string, _meta: unknown, value: T, ttlHours: number) {
      const entry = { value, fetchedAt: new Date(now()).toISOString() };
      if (ttlHours > 0) store.set(key, { ...entry, expiresAt: now() + ttlHours * 3_600_000 });
      return entry;
    },
  };
}

const globalCache = globalThis as unknown as { __researchMemoryCache?: ResearchCache; __researchCacheTableMissingUntil?: number };

function tableMissing(error: { code?: string; message?: string }): boolean {
  return error.code === "42P01" || error.code === "PGRST205" || /could not find the table|does not exist/i.test(error.message || "");
}

/** Keys in one lookup: each is 64 characters in the request's address, which has to stay a sane length. */
const MAX_LOOKUP = 50;

/** How long finished searches wait for each other before they're saved together. */
const SAVE_AFTER_MS = 200;

interface CacheRow {
  key: string;
  provider: string;
  operation: string;
  params: Record<string, unknown>;
  response: unknown;
  fetched_at: string;
  expires_at: string;
}

/** Memory first, then Supabase. Shared across requests in this server process. */
export function createResearchCache(): ResearchCache {
  const memory = (globalCache.__researchMemoryCache ??= createMemoryCache());
  const dbUsable = () => Boolean(getSupabase()) && (globalCache.__researchCacheTableMissingUntil ?? 0) < Date.now();
  const markMissing = () => {
    if ((globalCache.__researchCacheTableMissingUntil ?? 0) < Date.now()) {
      console.warn("[ResearchCache] research_cache table not found (run migration 007). Using memory only for now.");
    }
    globalCache.__researchCacheTableMissingUntil = Date.now() + 10 * 60_000;
  };
  const failed = (what: "read" | "write", error: { code?: string; message?: string }) => {
    if (tableMissing(error)) markMissing();
    else console.warn(`[ResearchCache] ${what} failed:`, error.message);
  };

  /** Several entries in one query. What can't be read is simply not in the answer. */
  async function readMany(keys: string[]): Promise<Map<string, CachedValue<unknown>>> {
    const found = new Map<string, CachedValue<unknown>>();
    try {
      const { data, error } = await getSupabase()!
        .from(TABLE)
        .select("key, response, fetched_at, expires_at")
        .in("key", keys)
        .gt("expires_at", new Date().toISOString());
      if (error) {
        failed("read", error);
        return found;
      }
      for (const row of data as Pick<CacheRow, "key" | "response" | "fetched_at" | "expires_at">[]) {
        const hoursLeft = (new Date(row.expires_at).getTime() - Date.now()) / 3_600_000;
        await memory.set(row.key, null, row.response, hoursLeft);
        found.set(row.key, { value: row.response, fetchedAt: row.fetched_at });
      }
    } catch (e) {
      failed("read", { message: e instanceof Error ? e.message : String(e) });
    }
    return found;
  }

  // Lookups asked for in the same moment leave together. The same key twice is one lookup.
  const waiting = new Map<string, Promise<CachedValue<unknown> | null>>();
  let batch: { keys: string[]; answer: Promise<Map<string, CachedValue<unknown>>> } | null = null;
  const lookUp = (key: string): Promise<CachedValue<unknown> | null> => {
    const already = waiting.get(key);
    if (already) return already;
    if (!batch || batch.keys.length >= MAX_LOOKUP) {
      const keys: string[] = [];
      const mine = {
        keys,
        answer: new Promise<void>((leave) => setTimeout(leave, 0)).then(() => {
          if (batch === mine) batch = null;
          return readMany(keys);
        }),
      };
      batch = mine;
    }
    batch.keys.push(key);
    const result = batch.answer.then((found) => found.get(key) ?? null).finally(() => waiting.delete(key));
    waiting.set(key, result);
    return result;
  };

  // Results finish one by one; they're saved together, and nobody waits for the save.
  const unsaved = new Map<string, CacheRow>();
  const saveAll = async () => {
    const rows = [...unsaved.values()];
    unsaved.clear();
    try {
      const { error } = await getSupabase()!.from(TABLE).upsert(rows);
      if (error) failed("write", error);
    } catch (e) {
      failed("write", { message: e instanceof Error ? e.message : String(e) });
    }
  };

  return {
    async get<T>(key: string) {
      const fromMemory = await memory.get<T>(key);
      if (fromMemory || !dbUsable()) return fromMemory;
      return (await lookUp(key)) as CachedValue<T> | null;
    },

    async set<T>(key: string, meta: { provider: string; operation: string; params: Record<string, unknown> } | null, value: T, ttlHours: number) {
      const entry = await memory.set(key, meta, value, ttlHours);
      if (!meta || ttlHours <= 0 || !dbUsable()) return entry;
      if (!unsaved.size) setTimeout(saveAll, SAVE_AFTER_MS);
      unsaved.set(key, {
        key,
        provider: meta.provider,
        operation: meta.operation,
        params: meta.params,
        response: value,
        fetched_at: entry.fetchedAt,
        expires_at: new Date(Date.now() + ttlHours * 3_600_000).toISOString(),
      });
      return entry;
    },
  };
}
