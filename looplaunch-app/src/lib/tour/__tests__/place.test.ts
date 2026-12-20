import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { PAD, between, glide, layout, place, type Box, type Screen } from "../place";

const SCREENS: { name: string; screen: Screen; card: { w: number; h: number } }[] = [
  { name: "computer", screen: { w: 1440, h: 900, top: 104, bottom: 0 }, card: { w: 380, h: 250 } },
  { name: "laptop", screen: { w: 1280, h: 640, top: 104, bottom: 0 }, card: { w: 380, h: 250 } },
  { name: "tablet", screen: { w: 820, h: 1180, top: 104, bottom: 0 }, card: { w: 380, h: 250 } },
  { name: "phone", screen: { w: 390, h: 844, top: 104, bottom: 0 }, card: { w: 366, h: 250 } },
  { name: "small phone", screen: { w: 320, h: 568, top: 104, bottom: 0 }, card: { w: 296, h: 300 } },
];
/** The same screens with the question bar at the bottom */
const WITH_BAR = SCREENS.map((s) => ({ ...s, name: `${s.name} with the question bar`, screen: { ...s.screen, bottom: 98 } }));
/** A part as the page has it, scrolled to wherever the placement asked for */
const settle = (doc: Box, s: (typeof SCREENS)[number], pageHeight: number, fixed = false) => {
  const max = Math.max(0, pageHeight - s.screen.h);
  const p = place(doc, s.card, s.screen, 0, max, fixed);
  const now = { ...doc, y: doc.y - p.scrollTo };
  return { ...p, max, ...layout(now, p.side, s.card, s.screen, fixed) };
};

describe("the tour's light and card", () => {
  for (const s of [...SCREENS, ...WITH_BAR]) {
    test(`${s.name}: every part of a long page is lit, and the card is whole and never on top of it`, () => {
      const pageHeight = 3000;
      for (const x of [16, s.screen.w * 0.4, s.screen.w - 120])
        for (const w of [90, s.screen.w * 0.45, s.screen.w - 32])
          for (const h of [36, 160, 420, 1600])
            for (const y of [120, 700, 1500, 2700, 2950]) {
              if (x + w > s.screen.w || y + h > pageHeight - s.screen.bottom) continue;
              const r = settle({ x, y, w, h }, s, pageHeight);
              const at = JSON.stringify({ x, y, w, h, side: r.side });
              assert.ok(r.scrollTo >= 0 && r.scrollTo <= r.max, `scroll ${at}`);
              assert.ok(r.card.x >= 0 && r.card.x + s.card.w <= s.screen.w && r.card.y >= 0 && r.card.y + s.card.h <= s.screen.h, `card inside ${at}`);
              assert.ok(r.hole.w > 30 && r.hole.h >= Math.min(h, 30), `something is lit ${at} ${JSON.stringify(r.hole)}`);
              const apart = r.card.x >= r.hole.x + r.hole.w || r.card.x + s.card.w <= r.hole.x || r.card.y >= r.hole.y + r.hole.h || r.card.y + s.card.h <= r.hole.y;
              assert.ok(apart, `card clear of the light ${at}`);
              assert.ok(r.hole.y + r.hole.h <= s.screen.h - s.screen.bottom, `the question bar stays dark ${at}`);
            }
    });
  }

  test("a long part right under the tabs shows its heading, and the mind map shows its middle", () => {
    for (const s of [SCREENS[3], SCREENS[4], WITH_BAR[3], WITH_BAR[4]]) {
      const part = { x: 16, y: 190, w: s.screen.w - 32, h: 900 };
      const r = settle(part, s, 1200);
      assert.ok(Math.abs(r.hole.y - (part.y - r.scrollTo - PAD)) < 1, `${s.name}: starts at the heading`);
    }
    const map = { x: 16, y: 200, w: 1408, h: 690 };
    assert.equal(place(map, SCREENS[0].card, SCREENS[0].screen, 0, 0, false, true).side, "dock-top");
    assert.equal(place(map, SCREENS[0].card, SCREENS[0].screen, 0, 0, false).side, "dock-bottom");
  });

  test("a button in the top bar gets the card under it, the question bar over it, and the page stays where it is", () => {
    for (const s of SCREENS) {
      const top = settle({ x: s.screen.w - 60, y: 12, w: 32, h: 32 }, s, 3000, true);
      assert.deepEqual([top.side, top.scrollTo], ["below", 0]);
      const bar = settle({ x: 16, y: s.screen.h - 80, w: s.screen.w - 32, h: 64 }, s, 3000, true);
      assert.deepEqual([bar.side, bar.scrollTo], ["above", 0]);
    }
  });

  test("the open side menu gets the card beside it", () => {
    assert.equal(settle({ x: 0, y: 56, w: 272, h: 844 }, SCREENS[0], 3000, true).side, "right");
  });

  test("no part: the card in the middle, nothing lit", () => {
    const { hole, card } = layout(null, "center", { w: 380, h: 250 }, SCREENS[0].screen, false);
    assert.deepEqual([hole.w, hole.h, card.x, card.y], [0, 0, 530, 325]);
  });

  test("the light has room around the part, and glides from one to the next", () => {
    const r = settle({ x: 300, y: 300, w: 200, h: 100 }, SCREENS[0], 900);
    assert.deepEqual([r.hole.w, r.hole.h], [200 + PAD * 2, 100 + PAD * 2]);
    const a = { x: 0, y: 0, w: 10, h: 10 }, b = { x: 100, y: 50, w: 30, h: 20 };
    assert.deepEqual(between(a, b, 0.5), { x: 50, y: 25, w: 20, h: 15 });
    assert.deepEqual([glide(0), glide(1), glide(2)], [0, 1, 1]);
  });
});
