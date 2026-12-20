/**
 * Where the tour's light and its card go. Pure numbers (no DOM), so every screen size can be tested.
 * All boxes are in window coordinates; `scroll` is how far the page is down.
 */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Beside the lit part, or pinned to an edge of the window when that part is too big to sit beside. */
export type Side = "below" | "above" | "right" | "left" | "dock-bottom" | "dock-top" | "center";

export interface Screen {
  w: number;
  h: number;
  /** What the page's own sticky bars cover at the top */
  top: number;
  /** What the question bar covers at the bottom. The card may sit over it, the light may not. */
  bottom: number;
}

export interface Placement {
  side: Side;
  /** Where the page should scroll to, so the part and the card are both in view */
  scrollTo: number;
}

/** Air between the part and the edge of the light */
export const PAD = 8;
const GAP = 14;
const EDGE = 12;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const inflate = (b: Box): Box => ({ x: b.x - PAD, y: b.y - PAD, w: b.w + PAD * 2, h: b.h + PAD * 2 });

/**
 * Picks the side with room for the card, and the scroll that shows both. `fixed` parts (the top bar,
 * the question bar, the side menu) don't move with the page, so nothing scrolls for them. When only a
 * piece of the part fits, it's the piece it starts with, unless what matters is in its `middle`.
 */
export function place(target: Box, card: { w: number; h: number }, screen: Screen, scroll: number, maxScroll: number, fixed: boolean, middle = false): Placement {
  const t = inflate(target);
  const floor = screen.h - EDGE;
  const roomRight = screen.w - EDGE - (t.x + t.w + GAP) >= card.w;
  const roomLeft = t.x - GAP - EDGE >= card.w;

  if (fixed) {
    if (t.y + t.h + GAP + card.h <= floor) return { side: "below", scrollTo: scroll };
    if (t.y - GAP - card.h >= EDGE) return { side: "above", scrollTo: scroll };
    return { side: roomRight ? "right" : roomLeft ? "left" : "dock-bottom", scrollTo: scroll };
  }

  const ceiling = screen.top + PAD;
  const room = floor - ceiling;
  const clear = Math.min(floor, screen.h - screen.bottom - PAD) - ceiling;
  /** The scroll that puts `height`, starting `offset` above the part, in the middle (or at the top when it's taller). */
  const centre = (offset: number, height: number) => {
    const y = ceiling + Math.max(0, ((height <= clear ? clear : room) - height) / 2);
    return clamp(scroll + t.y - offset - y, 0, maxScroll);
  };
  const after = (scrollTo: number) => t.y - (scrollTo - scroll);

  if (roomRight || roomLeft) return { side: roomRight ? "right" : "left", scrollTo: centre(0, Math.max(t.h, card.h)) };

  const stack = t.h + GAP + card.h;
  if (stack <= room) {
    const below = centre(0, stack);
    if (after(below) + stack <= floor) return { side: "below", scrollTo: below };
    const above = centre(card.h + GAP, stack);
    if (stack <= clear && after(above) - GAP - card.h >= screen.top) return { side: "above", scrollTo: above };
  }

  // Too tall to sit beside: the part starts at the top and the card waits at the bottom, over the rest of
  // it. Near the end of the page, where it can't scroll that far up, the card waits at the top instead.
  const toTop = clamp(scroll + t.y - ceiling, 0, maxScroll);
  const underCard = ceiling + card.h + GAP;
  const toUnder = clamp(scroll + t.y - underCard, 0, maxScroll);
  const shownAbove = Math.min(after(toTop) + t.h, floor - card.h - GAP) - Math.max(after(toTop), ceiling);
  const shownUnder = Math.min(after(toUnder) + t.h, screen.h - screen.bottom) - Math.max(after(toUnder), underCard);
  const startsUnder = after(toUnder) >= underCard - 1;
  if (!middle && !startsUnder && shownAbove >= Math.min(t.h, 120)) return { side: "dock-bottom", scrollTo: toTop };
  return shownUnder > shownAbove ? { side: "dock-top", scrollTo: toUnder } : { side: "dock-bottom", scrollTo: toTop };
}

/** The light and the card for a part that's at `target` right now. No part: the card in the middle, no light. */
export function layout(target: Box | null, side: Side, card: { w: number; h: number }, screen: Screen, fixed: boolean): { hole: Box; card: { x: number; y: number } } {
  const cardX = (x: number) => clamp(x, EDGE, Math.max(EDGE, screen.w - EDGE - card.w));
  const cardY = (y: number) => clamp(y, EDGE, Math.max(EDGE, screen.h - EDGE - card.h));
  if (!target || side === "center") {
    const at = { x: cardX((screen.w - card.w) / 2), y: cardY((screen.h - card.h) / 2) };
    return { hole: { x: screen.w / 2, y: at.y + card.h / 2, w: 0, h: 0 }, card: at };
  }

  const t = inflate(target);
  const middle = t.x + t.w / 2 - card.w / 2;
  const at =
    side === "below"
      ? { x: middle, y: t.y + t.h + GAP }
      : side === "above"
        ? { x: middle, y: t.y - GAP - card.h }
        : side === "dock-bottom"
          ? { x: middle, y: screen.h }
          : side === "dock-top"
            ? { x: middle, y: screen.top + PAD }
            : { x: side === "right" ? t.x + t.w + GAP : t.x - GAP - card.w, y: Math.max(t.y, fixed ? EDGE : screen.top + PAD) };
  const spot = { x: cardX(at.x), y: cardY(at.y) };

  // The light stays inside the window, clear of the bars that stay put and of a card pinned over the part
  const left = Math.max(t.x, 4);
  const right = Math.min(t.x + t.w, screen.w - 4);
  const top = Math.max(t.y, side === "dock-top" ? spot.y + card.h + GAP : fixed ? 4 : screen.top + 4);
  const bottom = Math.min(t.y + t.h, side === "dock-bottom" ? spot.y - GAP : screen.h - (fixed ? 0 : screen.bottom) - 4);
  return { hole: { x: left, y: top, w: Math.max(0, right - left), h: Math.max(0, bottom - top) }, card: spot };
}

/** Between two boxes, `p` from 0 to 1. */
export const between = (a: Box, b: Box, p: number): Box => ({
  x: a.x + (b.x - a.x) * p,
  y: a.y + (b.y - a.y) * p,
  w: a.w + (b.w - a.w) * p,
  h: a.h + (b.h - a.h) * p,
});

/** Quick off the mark, then settles */
export const glide = (p: number) => 1 - Math.pow(1 - clamp(p, 0, 1), 4);
