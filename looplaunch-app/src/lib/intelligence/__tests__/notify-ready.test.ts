import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { backgroundTicks, notifyWanted, readyMessages, readyTag, rememberNotify } from "../notify-ready";

/** A stand-in for sessionStorage */
function memoryStore() {
  const items = new Map<string, string>();
  return {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
    removeItem: (k: string) => void items.delete(k),
    size: () => items.size,
  };
}

describe("the Notify me choice", () => {
  test("is kept per analysis, so a remount during the wait remembers it", () => {
    const store = memoryStore();
    assert.equal(notifyWanted(store, "ll_a"), false);
    rememberNotify(store, "ll_a", true);
    assert.equal(notifyWanted(store, "ll_a"), true);
    assert.equal(notifyWanted(store, "ll_b"), false);
    rememberNotify(store, "ll_a", false);
    assert.equal(notifyWanted(store, "ll_a"), false);
    assert.equal(store.size(), 0);
  });

  test("without storage or an analysis it's simply off", () => {
    assert.equal(notifyWanted(undefined, "ll_a"), false);
    assert.equal(notifyWanted(memoryStore(), null), false);
    const refusing = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {},
    };
    assert.doesNotThrow(() => rememberNotify(refusing, "ll_a", true));
    assert.equal(notifyWanted(refusing, "ll_a"), false);
  });
});

describe("when the plan is ready", () => {
  test("a background tab gets the notification and the page keeps the toast", () => {
    assert.deepEqual(readyMessages({ asked: true, hidden: true, permission: "granted" }), { notification: true, toast: true });
  });

  test("a tab on screen gets only the toast", () => {
    assert.deepEqual(readyMessages({ asked: true, hidden: false, permission: "granted" }), { notification: false, toast: true });
  });

  test("nothing unless they asked, and no notification without permission", () => {
    assert.deepEqual(readyMessages({ asked: false, hidden: true, permission: "granted" }), { notification: false, toast: false });
    for (const permission of ["denied", "default", "unsupported"] as const) {
      assert.deepEqual(readyMessages({ asked: true, hidden: true, permission }), { notification: false, toast: true });
    }
  });

  test("each analysis has its own tag, so its notification never doubles", () => {
    assert.equal(readyTag("ll_a"), readyTag("ll_a"));
    assert.notEqual(readyTag("ll_a"), readyTag("ll_b"));
  });
});

describe("backgroundTicks", () => {
  test("keeps ticking where no worker can start (here, Node) and stops when asked", async () => {
    let ticks = 0;
    const stop = backgroundTicks(5, () => ticks++);
    await new Promise((r) => setTimeout(r, 40));
    stop();
    const seen = ticks;
    assert.ok(seen >= 2, `ticked ${seen} times`);
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(ticks, seen);
  });
});
