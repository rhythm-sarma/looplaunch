/**
 * A small in-memory cache for things that are read often and change rarely (the leaderboard,
 * someone's list of analyses, their email settings).
 *
 * - Requests for the same thing at the same moment share one load.
 * - `drop` forgets an entry. Call it on every change, before and after the save: a load that was
 *   already on its way then isn't kept, so an old value can't come back.
 * - `ttlMs` covers changes made elsewhere (the Supabase dashboard, a second server).
 *
 * Kept on globalThis by name: Next builds pages and API routes as separate bundles, and an API
 * route that changes something has to clear what a page reads.
 */

export interface SharedCache<T> {
  read(key: string, load: () => Promise<T>): Promise<T>;
  drop(key: string): void;
}

interface Entry {
  value: Promise<unknown>;
  /** When it stops being fresh. Infinity while it's loading. */
  until: number;
}

const shared = globalThis as unknown as { __sharedCaches?: Map<string, Map<string, Entry>> };

export function sharedCache<T>(
  name: string,
  { ttlMs, max = 500, keep = () => true, now = Date.now }: { ttlMs: number; max?: number; /** False for answers that mustn't be reused, like a failed read */ keep?: (value: T) => boolean; now?: () => number }
): SharedCache<T> {
  const caches = (shared.__sharedCaches ??= new Map());
  if (!caches.has(name)) caches.set(name, new Map());
  const entries = caches.get(name)!;

  return {
    read(key, load) {
      const hit = entries.get(key);
      if (hit && hit.until > now()) return hit.value as Promise<T>;

      const entry: Entry = { value: load(), until: Infinity };
      // Out and in again, so the entry refreshed longest ago is always the first one out
      entries.delete(key);
      entries.set(key, entry);
      if (entries.size > max) entries.delete(entries.keys().next().value!);

      const forget = () => {
        if (entries.get(key) === entry) entries.delete(key);
      };
      entry.value.then((value) => {
        if (keep(value as T)) entry.until = now() + ttlMs;
        else forget();
      }, forget);
      return entry.value as Promise<T>;
    },
    drop(key) {
      entries.delete(key);
    },
  };
}
