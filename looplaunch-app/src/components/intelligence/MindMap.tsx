"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { CalendarDays, ChartNoAxesColumn, Check, ChevronRight, Clapperboard, Compass, Maximize2, Minus, PencilLine, Plus, Scale, X, type LucideIcon } from "lucide-react";
import type { MindMapBranch, MindMapData, MindMapLeaf, MindMapLink } from "@/lib/intelligence/mind-map";
import { PRIMARY_INLINE } from "@/components/ui/fields";
import { Magnetic } from "@/components/ui/Magnetic";
import { SearchExpand } from "@/components/ui/SearchExpand";
import { display } from "./workspace/display-font";
import { dayIcon, fade, LINE, MARK, partIcon, TINT, type Tone } from "./workspace/plan-look";

/**
 * The analysis page's Mind map tab, drawn the way the founder's demo drew it (2026-12-08): the
 * business in the middle, branches to both sides (lib/intelligence/plan.ts mindMapFromPlan puts
 * the strategy left and the days and scripts right), each branch's points beyond it. Drag to move
 * around, scroll or pinch to zoom; clicking a box opens it in a panel, with a link to its place
 * in the other tabs. The map has no questions of its own: it only shows what the other tabs hold.
 *
 * Each branch has a colour and every point an icon (workspace/plan-look.ts), with the same meanings
 * as the other tabs: purple the week, red what to stop, green what to start, pink the content.
 * Pointing at a box lights its branch and quiets the rest.
 *
 * Each time the tab opens, the map grows out from the centre: the centre pops in, then each
 * branch's line draws out and its box springs in, then the points the same way. After that a dot
 * travels each main line now and then, until a box is open to read.
 */

export { parseMindMap, type MindMapBranch, type MindMapData, type MindMapLeaf, type MindMapLink } from "@/lib/intelligence/mind-map";

const EASE_OUT = [0.22, 1, 0.36, 1] as const;

// ─── Layout (world units: pixels at 100% zoom) ───
const ROOT = { w: 196, h: 58 };
/** The centre fits the business's name (about 8.5px a letter at 15px, plus its 16px sides), so a short name isn't lost in a wide box; a long one wraps to two lines at ROOT.w. */
const rootWidth = (name: string) => Math.round(Math.min(ROOT.w, Math.max(132, name.length * 8.5 + 32)));
const BRANCH = { w: 162, h: 42 };
const LEAF = { w: 268, h: 36 };
/** Centre of the map to a branch's centre */
const BX = 256;
/** Gap between a branch's edge and its points' edge */
const GAP = 52;
/** Centre of the map to a point's centre */
const CX = BX + BRANCH.w / 2 + GAP + LEAF.w / 2;
/** One row of points */
const RH = 46;
/** Rows of space between two branches on one side */
const BRANCH_GAP = 0.8;
const MIN_K = 0.25;
const MAX_K = 2;
/** Room the zoom buttons take at the top of the canvas */
const TOP_ROOM = 60;
/** The panel beside the map on wide canvases; below this width it's a sheet over the bottom */
const PANEL_W = 340;
const WIDE = 768;
const CANVAS = "var(--c-canvas)";

// ─── Colours and icons ───
/** For maps read from plain text, whose branches could be anything: a colour each, in order. */
const IN_ORDER: Tone[] = ["purple", "blue", "pink", "green", "red"];
const BRANCH_LOOK: Record<NonNullable<MindMapBranch["kind"]>, [Tone, LucideIcon]> = {
  strategy: ["blue", Compass],
  rules: ["red", Scale],
  days: ["purple", CalendarDays],
  content: ["pink", Clapperboard],
};
const branchLook = (b: MindMapBranch, bi: number): [Tone, LucideIcon | undefined] => (b.kind ? BRANCH_LOOK[b.kind] : [IN_ORDER[bi % IN_ORDER.length], undefined]);

/** Most points take their branch's colour; stop, start and track have their own. */
function leafLook(leaf: MindMapLeaf, branch: Tone): [Tone, LucideIcon | undefined] {
  switch (leaf.kind) {
    case "stop":
      return ["red", X];
    case "start":
      return ["green", Check];
    case "track":
      return ["blue", ChartNoAxesColumn];
    case "day":
      return [branch, dayIcon({ title: leaf.label.replace(/^.*? · /, ""), task: leaf.detail ?? "" })];
    case "part":
      return [branch, partIcon(leaf.label)];
    case "script":
      return [branch, Clapperboard];
    case "write":
      return [branch, PencilLine];
    default:
      return [branch, undefined];
  }
}

type Kind = "root" | "branch" | "leaf";
interface MapNode {
  id: string;
  kind: Kind;
  x: number;
  y: number;
  w: number;
  h: number;
  /** 1: grows to the right, -1: to the left */
  side: 1 | -1;
  parent?: string;
  label: string;
  branch?: MindMapBranch;
  leaf?: MindMapLeaf;
  /** The branch's place in the data, for the order things grow in */
  bi?: number;
  li?: number;
  tone?: Tone;
  icon?: LucideIcon;
}
interface View {
  x: number;
  y: number;
  k: number;
}

/** Which side each branch grows on: its own, or (older maps) the side with fewer rows so far, right first. */
function sidesOf(branches: MindMapBranch[]): ("left" | "right")[] {
  let left = 0;
  let right = 0;
  return branches.map((b) => {
    const rows = Math.max(1, b.leaves.length);
    const side = b.side ?? (right <= left ? "right" : "left");
    if (side === "right") right += rows;
    else left += rows;
    return side;
  });
}

function layout(data: MindMapData) {
  const root: MapNode = { id: "root", kind: "root", x: 0, y: 0, ...ROOT, w: rootWidth(data.root), side: 1, label: data.root };
  const nodes: MapNode[] = [root];
  const edges: { from: MapNode; to: MapNode }[] = [];
  const sides = sidesOf(data.branches);
  for (const side of ["left", "right"] as const) {
    const sg = side === "right" ? 1 : -1;
    const list = data.branches.map((b, bi) => ({ b, bi })).filter(({ bi }) => sides[bi] === side);
    const rows = list.map(({ b }) => Math.max(1, b.leaves.length));
    const total = rows.reduce((a, r) => a + r, 0) + BRANCH_GAP * Math.max(0, list.length - 1);
    let cur = -total / 2;
    list.forEach(({ b, bi }, i) => {
      const [tone, icon] = branchLook(b, bi);
      const bn: MapNode = { id: `b${bi}`, kind: "branch", x: sg * BX, y: (cur + rows[i] / 2) * RH, ...BRANCH, side: sg, parent: "root", label: b.label, branch: b, bi, tone, icon };
      nodes.push(bn);
      edges.push({ from: root, to: bn });
      b.leaves.forEach((leaf, li) => {
        const [leafTone, leafIcon] = leafLook(leaf, tone);
        const ln: MapNode = { id: `b${bi}l${li}`, kind: "leaf", x: sg * CX, y: (cur + li + 0.5) * RH, ...LEAF, side: sg, parent: bn.id, label: leaf.label, leaf, bi, li, tone: leafTone, icon: leafIcon };
        nodes.push(ln);
        edges.push({ from: bn, to: ln });
      });
      cur += rows[i] + BRANCH_GAP;
    });
  }
  // Keyboard order follows the data: the centre, then each branch with its points.
  nodes.sort((a, b) => (a.bi ?? -1) - (b.bi ?? -1) || (a.li ?? -1) - (b.li ?? -1));
  return { nodes, edges, byId: new Map(nodes.map((n) => [n.id, n])) };
}

const edgePath = (from: MapNode, to: MapNode) => {
  const sg = to.side;
  const x1 = from.x + (sg * from.w) / 2;
  const x2 = to.x - (sg * to.w) / 2;
  const m = (x1 + x2) / 2;
  return `M${x1},${from.y} C${m},${from.y} ${m},${to.y} ${x2},${to.y}`;
};

const zoomAround = (v: View, p: { x: number; y: number }, k: number): View => {
  const nk = Math.min(MAX_K, Math.max(MIN_K, k));
  return { k: nk, x: p.x - ((p.x - v.x) * nk) / v.k, y: p.y - ((p.y - v.y) * nk) / v.k };
};

const LINK_LABEL = (link: MindMapLink) =>
  "script" in link
    ? "Open the script"
    : link.tab === "content"
      ? "Go to the Content tab"
      : "day" in link
        ? "Open this day in Strategy"
        : "section" in link
          ? "Read it in Strategy"
          : "See it in Strategy";

const Tick = ({ size = 16 }: { size?: number }) => (
  <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" className="shrink-0">
    <circle cx="10" cy="10" r="9" fill={LINE.green} />
    <path d="M6 10.4 8.7 13 14 7.6" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** A branch's count: how many are done where that means something ("2/7"), else how many there are. */
const countOf = (b: MindMapBranch) => {
  const total = b.leaves.length;
  return b.leaves.some((l) => l.kind === "day" || l.kind === "script") ? `${b.leaves.filter((l) => l.done).length}/${total}` : `${total}`;
};

/** Everything a box says, for "Find in the map". */
const textOf = (n: MapNode) =>
  [n.label, n.leaf?.title, n.leaf?.meta, n.leaf?.detail, ...(n.leaf?.list ?? []), n.leaf?.note, n.kind === "branch" ? n.branch?.detail : ""].filter(Boolean).join(" ").toLowerCase();

interface MindMapViewProps {
  data: MindMapData;
  /** Takes an opened point to its place in the other tabs */
  onOpenLink?: (link: MindMapLink) => void;
}

/** Mounts each time the tab opens, so the map grows every time. */
export function MindMapView({ data, onOpenLink }: MindMapViewProps) {
  const reduce = useReducedMotion();
  const { nodes, edges, byId } = useMemo(() => layout(data), [data]);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 });
  // The view for event handlers, which outlive a render
  const viewRef = useRef(view);
  useLayoutEffect(() => {
    viewRef.current = view;
  }, [view]);
  // Moves the buttons, the fit and a reveal make glide; a drag, a pinch and the wheel follow the hand.
  const [glide, setGlide] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [canvasW, setCanvasW] = useState(0);
  const wide = canvasW >= WIDE;
  // Until they move the map themselves, it keeps fitting the canvas (a resize, the ☰ sidebar opening).
  const fitted = useRef(true);

  const fit = useCallback(
    (animate: boolean) => {
      const el = canvasRef.current;
      if (!el || nodes.length === 0) return;
      const W = el.clientWidth;
      const H = el.clientHeight;
      const x0 = Math.min(...nodes.map((n) => n.x - n.w / 2)) - 24;
      const x1 = Math.max(...nodes.map((n) => n.x + n.w / 2)) + 24;
      const y0 = Math.min(...nodes.map((n) => n.y - n.h / 2)) - 16;
      const y1 = Math.max(...nodes.map((n) => n.y + n.h / 2)) + 16;
      const room = H - TOP_ROOM - 36;
      // Phones would shrink the map past reading: there it opens at half size on the centre, ready to drag.
      const k = Math.max(W < 640 ? 0.5 : 0.3, Math.min(1.1, (W - 32) / (x1 - x0), room / (y1 - y0)));
      const y = (y1 - y0) * k <= room ? TOP_ROOM + room / 2 - (k * (y0 + y1)) / 2 : TOP_ROOM - k * y0;
      fitted.current = true;
      setGlide(animate);
      setView({ k, x: W / 2 - (k * (x0 + x1)) / 2, y });
    },
    [nodes]
  );

  // Fit before the first paint, then again whenever the canvas changes size (until they move it).
  useLayoutEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    setCanvasW(el.clientWidth);
    fit(false);
    const ro = new ResizeObserver(() => {
      setCanvasW(el.clientWidth);
      if (fitted.current) fit(false);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit]);

  /** Pans just enough to show a box beside the panel (wide) or above the sheet (narrow). */
  const reveal = useCallback(
    (n: MapNode, panelOpen: boolean) => {
      const el = canvasRef.current;
      if (!el) return;
      const W = el.clientWidth;
      const H = el.clientHeight;
      const v = viewRef.current;
      const area = {
        x0: 16,
        x1: panelOpen && W >= WIDE ? W - PANEL_W - 16 : W - 16,
        y0: TOP_ROOM,
        y1: panelOpen && W < WIDE ? H * 0.4 : H - 16,
      };
      const cx = v.x + n.x * v.k;
      const cy = v.y + n.y * v.k;
      const hw = (n.w * v.k) / 2;
      const hh = (n.h * v.k) / 2;
      const shift = (c: number, half: number, lo: number, hi: number) =>
        hi - lo < half * 2 ? (lo + hi) / 2 - c : c - half < lo ? lo - (c - half) : c + half > hi ? hi - (c + half) : 0;
      const dx = shift(cx, hw, area.x0, area.x1);
      const dy = shift(cy, hh, area.y0, area.y1);
      if (!dx && !dy) return;
      setGlide(true);
      setView({ ...v, x: v.x + dx, y: v.y + dy });
    },
    []
  );

  const select = (id: string | null) => {
    setSelected(id);
    const n = id ? byId.get(id) : null;
    if (n) window.setTimeout(() => reveal(n, true), 30);
  };

  // ─── Moving and zooming ───
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ x: number; y: number; view: View; moved: boolean; pinch?: { dist: number; mid: { x: number; y: number }; view: View } } | null>(null);
  const swallowClick = useRef(false);

  const local = (clientX: number, clientY: number) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("[data-mm-ui]")) return;
    swallowClick.current = false;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) {
      gesture.current = { x: e.clientX, y: e.clientY, view: viewRef.current, moved: false };
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = {
        x: 0,
        y: 0,
        view: viewRef.current,
        moved: true,
        pinch: { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, mid: local((a.x + b.x) / 2, (a.y + b.y) / 2), view: viewRef.current },
      };
      canvasRef.current?.setPointerCapture(e.pointerId);
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g || !pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (g.pinch && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const mid = local((a.x + b.x) / 2, (a.y + b.y) / 2);
      const zoomed = zoomAround(g.pinch.view, g.pinch.mid, (g.pinch.view.k * Math.hypot(a.x - b.x, a.y - b.y)) / g.pinch.dist);
      fitted.current = false;
      setGlide(false);
      setView({ ...zoomed, x: zoomed.x + mid.x - g.pinch.mid.x, y: zoomed.y + mid.y - g.pinch.mid.y });
      return;
    }
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (!g.moved && Math.abs(dx) + Math.abs(dy) > 4) {
      g.moved = true;
      setDragging(true);
      canvasRef.current?.setPointerCapture(e.pointerId);
    }
    if (g.moved) {
      fitted.current = false;
      setGlide(false);
      setView({ ...g.view, x: g.view.x + dx, y: g.view.y + dy });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (!pointers.current.delete(e.pointerId)) return;
    if (gesture.current?.moved) swallowClick.current = true;
    if (pointers.current.size === 1) {
      // One finger left after a pinch: carry on as a drag from where it is.
      const [p] = [...pointers.current.values()];
      gesture.current = { x: p.x, y: p.y, view: viewRef.current, moved: true };
    } else if (pointers.current.size === 0) {
      gesture.current = null;
      setDragging(false);
    }
  };

  // The wheel (and a trackpad pinch, which arrives as a wheel with ctrlKey) zooms around the pointer.
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest("[data-mm-ui]")) return;
      e.preventDefault();
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
      const v = viewRef.current;
      fitted.current = false;
      setGlide(false);
      setView(zoomAround(v, local(e.clientX, e.clientY), v.k * Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0022))));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const zoomBy = (f: number) => {
    const el = canvasRef.current;
    if (!el) return;
    fitted.current = false;
    setGlide(true);
    setView((v) => zoomAround(v, { x: el.clientWidth / 2, y: el.clientHeight / 2 }, v.k * f));
  };

  // Esc closes the panel.
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected]);

  // ─── What's lit: the open box and the line back to the centre ───
  const path = useMemo(() => {
    const s = new Set<string>();
    let id = selected;
    while (id) {
      s.add(id);
      id = byId.get(id)?.parent ?? null;
    }
    return s;
  }, [selected, byId]);

  // ─── Find in the map: what matches, in reading order ───
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? nodes.filter((n) => n.kind !== "root" && textOf(n).includes(q)).map((n) => n.id) : null;
  }, [query, nodes]);
  const foundAt = found && selected ? found.indexOf(selected) : -1;
  const nextFound = () => {
    if (found?.length) select(found[(foundAt + 1) % found.length]);
  };

  // ─── What's quiet: everything that isn't found, or isn't in the branch being looked at ───
  const inView = byId.get(hovered ?? selected ?? "");
  const quiet = (n: MapNode) => {
    if (n.kind === "root") return false;
    if (found) return !found.includes(n.id) && n.id !== selected;
    return inView?.bi !== undefined && n.bi !== inView.bi;
  };

  // ─── Growing ───
  const branchOrder = data.branches.length;
  const at = (n: MapNode, line: boolean): number | null => {
    if (reduce) return null;
    if (n.kind === "root") return 0.05;
    const branchAt = 0.2 + (n.bi ?? 0) * 0.08;
    if (n.kind === "branch") return branchAt + (line ? 0 : 0.12);
    return 0.2 + branchOrder * 0.08 + 0.05 + (n.bi ?? 0) * 0.05 + (n.li ?? 0) * 0.025 + (line ? 0 : 0.1);
  };

  if (data.branches.length === 0) {
    return (
      <section aria-label="Mind map" className="rounded-[12px] bg-surface px-6 py-16 text-center text-[14px] text-soft">
        This strategy is too short for a mind map.
      </section>
    );
  }

  const sel = selected ? byId.get(selected) : undefined;

  return (
    <section aria-label="Mind map" className="relative rounded-[12px] border border-edge bg-canvas overflow-hidden">
      <div
        ref={canvasRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClickCapture={(e) => {
          if (!swallowClick.current) return;
          swallowClick.current = false;
          e.stopPropagation();
          e.preventDefault();
        }}
        onClick={(e) => {
          // A click on the open canvas closes the panel.
          if (!(e.target as HTMLElement).closest("[data-mm-node],[data-mm-ui]")) setSelected(null);
        }}
        className={`relative h-[max(420px,calc(100svh-19rem))] lg:h-[max(500px,calc(100svh-15.5rem))] overflow-hidden touch-none select-none ${
          dragging ? "cursor-grabbing [&_button]:cursor-grabbing" : "cursor-grab"
        }`}
      >
        {/* The world: everything in it moves and scales together */}
        <div
          className="absolute left-0 top-0 origin-top-left"
          style={{
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`,
            transition: glide ? "transform 0.38s cubic-bezier(0.22, 1, 0.36, 1)" : "none",
          }}
        >
          <svg className="absolute left-0 top-0 overflow-visible" width={1} height={1} aria-hidden="true">
            {edges.map(({ from, to }) => {
              const lit = path.has(from.id) && path.has(to.id);
              const main = to.kind === "branch";
              const delay = at(to, true);
              return (
                <motion.path
                  key={to.id}
                  d={edgePath(from, to)}
                  fill="none"
                  stroke={LINE[to.tone ?? "blue"]}
                  strokeWidth={main || lit ? 2 : 1.5}
                  className="transition-[stroke-opacity] duration-200"
                  strokeOpacity={quiet(to) ? 0.14 : lit || main ? 1 : 0.5}
                  initial={delay === null ? false : { pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ delay: delay ?? 0, duration: 0.36, ease: EASE_OUT }}
                />
              );
            })}
          </svg>

          {nodes.map((n) => {
            const isSel = selected === n.id;
            const lit = path.has(n.id) || hovered === n.id;
            const done = n.leaf?.done;
            const next = n.leaf?.next;
            const delay = at(n, false);
            const tone = n.tone ?? "blue";
            const Icon = n.icon;
            // A branch is a block of its colour; a point is dark with a coloured icon, and fills in when it's open or next.
            const filled = n.kind === "branch" || isSel || next;
            const look: React.CSSProperties =
              n.kind === "root"
                ? { background: "var(--c-ink)", color: "var(--c-page)", borderColor: "transparent" }
                : {
                    background: filled ? TINT[tone] : "var(--c-tile)",
                    borderColor: isSel ? LINE[tone] : lit ? fade(LINE[tone], 70) : n.kind === "branch" || next ? fade(LINE[tone], 35) : "var(--c-line)",
                    color: n.kind === "branch" ? MARK[tone] : isSel || lit || next ? "var(--c-ink)" : done ? "var(--c-muted)" : "var(--c-body)",
                  };
            return (
              <motion.div
                key={n.id}
                className="absolute"
                style={{ left: n.x - n.w / 2, top: n.y - n.h / 2, width: n.w, height: n.h, transformOrigin: n.side === 1 ? "0% 50%" : "100% 50%" }}
                initial={delay === null ? false : n.kind === "root" ? { opacity: 0, scale: 0.7 } : { opacity: 0, scale: 0.82, x: -14 * n.side }}
                animate={{ opacity: 1, scale: 1, x: 0 }}
                transition={{ delay: delay ?? 0, type: "spring", duration: 0.5, bounce: n.kind === "leaf" ? 0.18 : 0.34, opacity: { delay: delay ?? 0, duration: 0.18 } }}
              >
                <button
                  type="button"
                  data-mm-node=""
                  onClick={() => select(isSel ? null : n.id)}
                  onFocus={() => reveal(n, Boolean(selected))}
                  onPointerEnter={(e) => {
                    if (e.pointerType === "mouse" && !dragging) setHovered(n.id);
                  }}
                  onPointerLeave={() => setHovered((h) => (h === n.id ? null : h))}
                  aria-pressed={isSel}
                  aria-label={`${n.leaf?.title ?? n.label}${done ? ", done" : next ? ", next up" : ""}`}
                  title={n.leaf?.title ?? n.label}
                  className={`relative w-full h-full flex items-center gap-2 border transition-[opacity,background-color,border-color,color] duration-200 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 ${
                    n.kind === "root"
                      ? "rounded-[12px] justify-center px-4 text-[15px] font-semibold leading-[1.2] text-center"
                      : n.kind === "branch"
                        ? "rounded-[10px] px-3 text-[14px] font-semibold"
                        : "rounded-[8px] px-3 text-[13px]"
                  } ${quiet(n) ? "opacity-30" : "opacity-100"}`}
                  style={{ ...look, "--tw-ring-offset-color": CANVAS } as React.CSSProperties}
                >
                  {n.kind === "root" ? (
                    <span className="line-clamp-2 text-balance [overflow-wrap:anywhere]">{n.label}</span>
                  ) : n.kind === "branch" ? (
                    <>
                      {Icon && <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />}
                      <span className="truncate">{n.label}</span>
                      <span className="ml-auto shrink-0 text-[12px] font-medium tabular-nums">{n.branch && countOf(n.branch)}</span>
                    </>
                  ) : (
                    <>
                      {done ? <Tick size={15} /> : Icon && <Icon className="w-[15px] h-[15px] shrink-0" style={{ color: MARK[tone] }} aria-hidden="true" />}
                      <span className={`truncate ${done ? "line-through decoration-muted/70" : ""}`}>{n.label}</span>
                      {next && (
                        // On the box's edge, so it takes no room from the title
                        <span className="absolute -top-[9px] right-2.5 rounded-[5px] px-1.5 text-[12px] leading-[17px] font-semibold text-canvas" style={{ background: MARK[tone] }}>
                          Next
                        </span>
                      )}
                    </>
                  )}
                </button>
              </motion.div>
            );
          })}
        </div>

        {/* Zoom, and finding a word in the map */}
        <div data-mm-ui="" className="absolute left-3 top-3 sm:left-4 sm:top-4 z-10 flex gap-2">
        <div className="flex rounded-[8px] border border-line bg-surface overflow-hidden">
          {(
            [
              ["Zoom out", Minus, "out"],
              ["Zoom in", Plus, "in"],
              ["Fit the map", Maximize2, "fit"],
            ] as const
          ).map(([label, Icon, action], i) => (
            <button
              key={label}
              type="button"
              onClick={() => (action === "fit" ? fit(true) : zoomBy(action === "in" ? 1.2 : 1 / 1.2))}
              aria-label={label}
              title={label}
              className={`w-9 h-9 flex items-center justify-center text-muted hover:text-ink hover:bg-field transition-colors cursor-pointer ${i ? "border-l border-line" : ""}`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
            </button>
          ))}
        </div>
        <SearchExpand
          label="Find in the map"
          value={query}
          onChange={setQuery}
          onNext={nextFound}
          result={found ? (found.length === 0 ? "None" : foundAt >= 0 ? `${foundAt + 1} of ${found.length}` : `${found.length} found`) : undefined}
        />
        </div>
        <p className="pointer-events-none absolute left-4 bottom-3 text-[12px] text-muted">
          <span className="pointer-coarse:hidden">Click any box to read it. Drag to move, scroll to zoom.</span>
          <span className="hidden pointer-coarse:inline">Tap any box to read it. Drag to move, pinch to zoom.</span>
        </p>

        {/* The open box */}
        <AnimatePresence>
          {sel && (
            <motion.aside
              key="panel"
              data-mm-ui=""
              aria-label={sel.leaf?.title ?? sel.label}
              initial={wide ? { opacity: 0, x: 24 } : { opacity: 0, y: 32 }}
              animate={{ opacity: 1, x: 0, y: 0 }}
              exit={wide ? { opacity: 0, x: 24, transition: { duration: 0.16 } } : { opacity: 0, y: 32, transition: { duration: 0.16 } }}
              transition={{ duration: 0.26, ease: EASE_OUT }}
              className={`absolute z-20 bg-canvas overflow-y-auto overscroll-contain cursor-auto select-text ${
                wide ? "right-0 top-0 bottom-0 border-l border-edge" : "left-0 right-0 bottom-0 max-h-[58%] rounded-t-[12px] border-t border-line"
              }`}
              style={wide ? { width: PANEL_W } : undefined}
            >
              <Panel node={sel} data={data} byId={byId} onSelect={select} onClose={() => setSelected(null)} onOpenLink={onOpenLink} />
            </motion.aside>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}

// ──────────────────────────────────────────────
// The panel: one box, read in full
// ──────────────────────────────────────────────

function Panel({
  node,
  data,
  byId,
  onSelect,
  onClose,
  onOpenLink,
}: {
  node: MapNode;
  data: MindMapData;
  byId: Map<string, MapNode>;
  onSelect: (id: string) => void;
  onClose: () => void;
  onOpenLink?: (link: MindMapLink) => void;
}) {
  const leaf = node.leaf;
  const tone = node.tone;
  const Icon = node.icon;
  const parent = byId.get(node.parent ?? "");
  const eyebrow = node.kind === "root" ? (data.summary ? "The big idea" : "Your plan at a glance") : node.kind === "branch" ? "Part of the plan" : parent?.label;
  const title = leaf?.title ?? node.label;
  const detail = node.kind === "root" ? data.summary : node.kind === "branch" ? node.branch?.detail : leaf?.detail;
  // The centre lists the branches and a branch its points, so the panel walks the map too.
  const children = (
    node.kind === "root" ? data.branches.map((_, bi) => `b${bi}`) : node.kind === "branch" ? (node.branch?.leaves ?? []).map((_, li) => `b${node.bi}l${li}`) : []
  ).flatMap((id) => byId.get(id) ?? []);
  // A list of things to stop or start is marked that way; anything else is steps in order.
  const ItemIcon = leaf?.kind === "stop" ? X : leaf?.kind === "start" ? Check : null;

  return (
    <motion.div key={node.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.24, ease: EASE_OUT }}>
      {/* The box's own colour, so the panel reads as that box opened */}
      <header className="p-5 sm:p-6" style={{ background: tone ? TINT[tone] : "var(--c-raised)" }}>
        <div className="flex items-start justify-between gap-3">
          <p className="flex items-center gap-2 text-[14px] font-semibold" style={{ color: tone ? MARK[tone] : "var(--c-soft)" }}>
            {Icon && <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />}
            {eyebrow}
          </p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mt-1.5 -mr-1.5 w-9 h-9 shrink-0 rounded-[8px] flex items-center justify-center text-soft hover:text-ink hover:bg-page/40 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <h3 className={`${display} mt-2 text-[20px] leading-[1.25] font-semibold text-ink text-balance [overflow-wrap:anywhere]`}>{title}</h3>
        {leaf?.meta && <p className="mt-1.5 text-[14px] text-body">{leaf.meta}</p>}
        {leaf?.done && (
          <p className="mt-2 inline-flex items-center gap-1.5 text-[14px] font-semibold" style={{ color: MARK.green }}>
            <Tick size={15} />
            Done
          </p>
        )}
      </header>
      <div className="p-5 sm:p-6">
        {detail && <p className="text-[15px] leading-relaxed text-body text-pretty">{detail}</p>}
        {leaf?.list && leaf.list.length > 0 && (
          <ol className={`space-y-2.5 ${detail ? "mt-4" : ""}`}>
            {leaf.list.map((item, i) => (
              <li key={item} className="flex gap-2.5 text-[15px] leading-relaxed text-body">
                <span className="w-5 shrink-0 font-semibold tabular-nums" style={{ color: tone ? MARK[tone] : "var(--c-soft)" }}>
                  {ItemIcon ? <ItemIcon className="w-4 h-4 mt-[5px]" aria-hidden="true" /> : leaf.list!.length > 1 ? `${i + 1}.` : "·"}
                </span>
                <span className="min-w-0 text-pretty">{item}</span>
              </li>
            ))}
          </ol>
        )}
        {leaf?.note && <p className="mt-4 text-[15px] leading-relaxed text-soft text-pretty">{leaf.note}</p>}
        {children.length > 0 && (
          <ul className="mt-4 -mx-2.5 space-y-0.5">
            {children.map((c) => {
              const done = c.leaf?.done;
              const ChildIcon = c.icon;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(c.id)}
                    className="group w-full min-h-10 flex items-center gap-2.5 px-2.5 py-2 rounded-[8px] text-left text-[15px] text-body hover:text-ink hover:bg-field transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ink"
                  >
                    {done ? <Tick size={16} /> : ChildIcon && <ChildIcon className="w-4 h-4 shrink-0" style={{ color: MARK[c.tone ?? "blue"] }} aria-hidden="true" />}
                    <span className={`min-w-0 flex-1 truncate ${done ? "text-muted line-through decoration-muted/70" : ""}`}>{c.label}</span>
                    <ChevronRight className="w-4 h-4 shrink-0 text-muted transition-transform duration-200 group-hover:translate-x-[2px]" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {leaf?.link && onOpenLink && (
          <div className="mt-5">
            <Magnetic>
              <button type="button" onClick={() => onOpenLink(leaf.link!)} className={`${PRIMARY_INLINE} group`}>
                {LINK_LABEL(leaf.link)}
                <ChevronRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-[2px]" aria-hidden="true" />
              </button>
            </Magnetic>
          </div>
        )}
      </div>
    </motion.div>
  );
}
