import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { sharedCache } from "../shared-cache";

const later = <T>(value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), 2));

describe("shared cache", () => {
  test("requests at the same moment share one load, and later ones reuse it until it's old", async () => {
    let now = 0;
    let loads = 0;
    const cache = sharedCache<number>("t-share", { ttlMs: 100, now: () => now });
    const load = () => later(++loads);
    assert.deepEqual(await Promise.all([cache.read("a", load), cache.read("a", load), cache.read("b", load)]), [1, 1, 2]);
    now = 99;
    assert.equal(await cache.read("a", load), 1);
    now = 101;
    assert.equal(await cache.read("a", load), 3);
  });

  test("a load that was on its way when something changed isn't kept", async () => {
    const cache = sharedCache<string>("t-drop", { ttlMs: 1000 });
    const early = cache.read("a", () => later("before the change"));
    cache.drop("a");
    assert.equal(await early, "before the change");
    assert.equal(await cache.read("a", () => later("after it")), "after it");
    assert.equal(await cache.read("a", () => later("not loaded")), "after it");
  });

  test("a failed load is tried again, and so is an answer that isn't worth keeping", async () => {
    const cache = sharedCache<string | null>("t-fail", { ttlMs: 1000, keep: (v) => v !== null });
    await assert.rejects(cache.read("a", () => Promise.reject(new Error("down"))));
    assert.equal(await cache.read("a", () => later(null)), null);
    assert.equal(await cache.read("a", () => later("up")), "up");
  });

  test("holds only so many", async () => {
    const cache = sharedCache<number>("t-max", { ttlMs: 1000, max: 2 });
    for (const [i, key] of ["a", "b", "c"].entries()) await cache.read(key, () => later(i));
    assert.equal(await cache.read("c", () => later(9)), 2);
    assert.equal(await cache.read("a", () => later(9)), 9, "the oldest went");
  });

  test("the same name is the same cache everywhere (pages and API routes are separate bundles)", async () => {
    await sharedCache<number>("t-name", { ttlMs: 1000 }).read("a", () => later(1));
    assert.equal(await sharedCache<number>("t-name", { ttlMs: 1000 }).read("a", () => later(2)), 1);
  });
});
