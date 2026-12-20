import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { FakeSupabase } from "../../db/__tests__/fake-supabase";
import { cacheKey, createResearchCache } from "../cache";

const key = (q: string) => cacheKey("serpapi", "google", { q });
const soon = new Date(Date.now() + 3_600_000).toISOString();
const row = (q: string) => ({ key: key(q), response: `saved ${q}`, fetched_at: "2026-12-19T00:00:00.000Z", expires_at: soon });

describe("research cache", () => {
  test("ten searches starting together look themselves up in one query", async () => {
    const db = new FakeSupabase({ research_cache: [row("q0"), row("q1")] }).install();
    const cache = createResearchCache();
    const found = await Promise.all(Array.from({ length: 10 }, (_, i) => cache.get<string>(key(`q${i}`))));
    assert.equal(db.take("research_cache").length, 1);
    assert.deepEqual(found.slice(0, 3).map((f) => f?.value ?? null), ["saved q0", "saved q1", null]);
    assert.equal(found[0]?.fetchedAt, "2026-12-19T00:00:00.000Z", "cached data keeps the day it's from");

    assert.equal((await cache.get<string>(key("q0")))?.value, "saved q0");
    assert.equal(db.take("research_cache").length, 0, "after that it's in memory");
  });

  test("results are saved together, and nobody waits for the save", async () => {
    const db = new FakeSupabase().install();
    const cache = createResearchCache();
    await Promise.all(["n1", "n2", "n3"].map((q) => cache.set(key(q), { provider: "serpapi", operation: "google", params: { q } }, q, 72)));
    assert.equal(db.take("research_cache").length, 0);
    await new Promise((r) => setTimeout(r, 260));
    assert.deepEqual(db.take("research_cache"), [{ table: "research_cache", action: "upsert", rows: 3 }]);
  });

  test("a database that can't be read means searching again, not failing", async () => {
    const db = new FakeSupabase({ research_cache: [row("down")] }).install();
    db.fail = () => "timeout";
    assert.equal(await createResearchCache().get(key("down")), null);
  });
});
