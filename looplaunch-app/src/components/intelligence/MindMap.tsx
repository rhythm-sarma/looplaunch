"use client";

import { useEffect, useState } from "react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { ChevronRight } from "lucide-react";
import type { MindMapData, MindMapLink } from "@/lib/intelligence/mind-map";

/**
 * The plan as a mind map, for people who'd rather not read the whole thing: the analysis page's
 * Mind map tab. Branches are the plan's parts (lib/intelligence/plan.ts mindMapFromPlan, or the
 * answer's sections via lib/intelligence/mind-map.ts for older analyses). Tapping a branch opens
 * it; tapping a point shows it in full, with a link to its place in the other tabs.
 *
 * Every time the tab opens, the map grows out from the centre: the centre pops in, then each
 * branch's line draws out and its box slides in, one after another, then the open branch's
 * points the same way.
 */

export { parseMindMap, type MindMapBranch, type MindMapData, type MindMapLeaf, type MindMapLink } from "@/lib/intelligence/mind-map";

// ──────────────────────────────────────────────
// Dialog
// ──────────────────────────────────────────────

/** One data hue: branches are told apart by their labels and place in the tree, not by colour. */
const HUE = "#8B5CF6";
const LINE = "#3F3F46";
const ROW_PAD = 8; // vertical padding around every node row
const NODE_H = 40; // one-line node height; longer labels wrap and grow downwards
const ROOT_H = 56;
// Length of each connector arm. The tree grows sideways where it fits (1024px and up); on phones
// and tablets it grows downwards instead (each level indented under its parent), with shorter arms.
const ARM = "var(--arm)";
const TREE = "[--arm:20px] lg:[--arm:32px]";
// Connectors meet each node at the middle of its first line (10px padding + half a 20px line).
const CENTER_Y = ROW_PAD + NODE_H / 2;

// ─── Growing ───
const EASE_OUT = [0.22, 1, 0.36, 1] as const;
/** Gap between one branch (or point) starting to grow and the next */
const BRANCH_STEP = 0.08;
const LEAF_STEP = 0.05;
/** When the branches start: once the centre and its stem are in */
const BRANCHES_AT = 0.3;

/** A connector line that draws itself out from where it starts. */
function Line({ className, style, axis, delay }: { className?: string; style: React.CSSProperties; axis: "x" | "y"; delay: number | null }) {
  return (
    <motion.span
      aria-hidden="true"
      className={className}
      style={{ ...style, transformOrigin: axis === "x" ? "left center" : "center top" }}
      initial={delay === null ? false : axis === "x" ? { scaleX: 0 } : { scaleY: 0 }}
      animate={axis === "x" ? { scaleX: 1 } : { scaleY: 1 }}
      transition={{ delay: delay ?? 0, duration: 0.22, ease: EASE_OUT }}
    />
  );
}

/** A node sliding in from its line. */
const nodeIn = (delay: number | null) => ({
  initial: delay === null ? (false as const) : { opacity: 0, x: -10, scale: 0.96 },
  animate: { opacity: 1, x: 0, scale: 1 },
  transition: { delay: delay ?? 0, type: "spring" as const, duration: 0.42, bounce: 0.22 },
});

/**
 * The elbow lines that join a row to its parent's spine. Sideways, the first row meets its parent
 * head on; downwards, its spine also reaches up to the parent above it. `delay` null: no drawing.
 */
function Connector({ first, last, delay }: { first: boolean; last: boolean; delay: number | null }) {
  const after = (s: number) => (delay === null ? null : delay + s);
  return (
    <>
      <Line axis="y" delay={delay} className={`absolute left-0 top-0 w-px ${first ? "lg:hidden" : ""}`} style={{ height: CENTER_Y, background: LINE }} />
      {!last && <Line axis="y" delay={after(0.12)} className="absolute left-0 bottom-0 w-px" style={{ top: CENTER_Y, background: LINE }} />}
      <Line axis="x" delay={after(0.06)} className="absolute left-0 h-px" style={{ top: CENTER_Y, width: ARM, background: LINE }} />
    </>
  );
}

const Stub = ({ delay }: { delay: number | null }) => (
  <Line axis="x" delay={delay} className="hidden lg:block h-px shrink-0" style={{ width: ARM, marginTop: NODE_H / 2, background: LINE }} />
);

interface MindMapViewProps {
  data: MindMapData;
  /** Takes an opened point to its place in the other tabs */
  onOpenLink?: (link: MindMapLink) => void;
}

const LINK_LABEL = (link: MindMapLink) => ("script" in link ? "Open the script" : "Open in Strategy");

/** The map in its own card, with "Open all". Mounts each time the tab opens, so the map grows every time. */
export function MindMapView({ data, onOpenLink }: MindMapViewProps) {
  const [openBranches, setOpenBranches] = useState<Set<number>>(() => new Set([0]));
  const [openLeaf, setOpenLeaf] = useState<string | null>(null);
  const [showSummary, setShowSummary] = useState(false);

  const branchCount = data.branches.length;
  const allOpen = branchCount > 0 && openBranches.size === branchCount;

  const toggleBranch = (i: number) =>
    setOpenBranches((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  return (
    <section aria-labelledby="mind-map-title" className="rounded-[20px] bg-[#111114] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 sm:px-6 pt-5">
        <div className="min-w-0">
          <h2 id="mind-map-title" className="text-[16px] font-semibold text-[#F4F4F5]">
            Mind map
          </h2>
          <p className="mt-0.5 text-[14px] leading-snug text-[#B4B4BC]">Tap a branch to open it, and a point to read it in full.</p>
        </div>
        {branchCount > 1 && (
          <button
            type="button"
            onClick={() => {
              setOpenBranches(allOpen ? new Set() : new Set(data.branches.map((_, i) => i)));
              setOpenLeaf(null);
            }}
            className="h-9 px-4 rounded-full bg-[#1C1C21] hover:bg-[#232329] text-[14px] font-medium text-[#F4F4F5] active:scale-[0.98] transition cursor-pointer"
          >
            {allOpen ? "Close all" : "Open all"}
          </button>
        )}
      </div>

      <div className="overflow-x-auto px-4 sm:px-8 pt-6 pb-8">
        {branchCount === 0 ? (
          <p className="text-[14px] text-[#B4B4BC] text-center py-10">This strategy is too short for a mind map.</p>
        ) : (
          <MindMapTree
            data={data}
            openBranches={openBranches}
            toggleBranch={toggleBranch}
            openLeaf={openLeaf}
            setOpenLeaf={setOpenLeaf}
            showSummary={showSummary}
            setShowSummary={setShowSummary}
            onOpenLink={onOpenLink}
          />
        )}
      </div>
    </section>
  );
}

// ──────────────────────────────────────────────
// The tree
// ──────────────────────────────────────────────

interface MindMapTreeProps {
  data: MindMapData;
  openBranches: Set<number>;
  toggleBranch: (i: number) => void;
  openLeaf: string | null;
  setOpenLeaf: (key: string | null) => void;
  showSummary: boolean;
  setShowSummary: (fn: (s: boolean) => boolean) => void;
  onOpenLink?: (link: MindMapLink) => void;
}

/** Mounts each time the map opens, so the map grows out from the centre every time. */
function MindMapTree({ data, openBranches, toggleBranch, openLeaf, setOpenLeaf, showSummary, setShowSummary, onOpenLink }: MindMapTreeProps) {
  const reduce = useReducedMotion();
  const branchCount = data.branches.length;
  // Points that are open when the map opens wait for the branches; ones opened later grow at once.
  const leavesAt = BRANCHES_AT + branchCount * BRANCH_STEP + 0.1;
  const [introOver, setIntroOver] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setIntroOver(true), leavesAt * 1000);
    return () => window.clearTimeout(t);
  }, [leavesAt]);

  const at = (seconds: number) => (reduce ? null : seconds);

  return (
    <div className={`flex flex-col lg:flex-row lg:items-start w-full lg:w-max mx-auto ${TREE}`}>
      {/* Centre */}
      <div className="lg:w-48 shrink-0" style={{ marginTop: CENTER_Y - ROOT_H / 2 }}>
        <motion.button
          type="button"
          onClick={() => data.summary && setShowSummary((s) => !s)}
          aria-expanded={data.summary ? showSummary : undefined}
          className={`w-full rounded-2xl bg-[#F4F4F5] text-[#09090B] px-4 text-center text-sm font-semibold leading-snug flex items-center justify-center ${
            data.summary ? "cursor-pointer hover:bg-white" : "cursor-default"
          }`}
          style={{ height: ROOT_H }}
          initial={reduce ? false : { opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.06, type: "spring", duration: 0.45, bounce: 0.35 }}
        >
          <span className="line-clamp-2">{data.root}</span>
        </motion.button>
        <AnimatePresence initial={false}>
          {showSummary && data.summary && (
            <motion.p
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.22, ease: EASE_OUT }}
              className="overflow-hidden"
            >
              <span className="block mt-2 rounded-xl bg-[#1C1C21] p-3 text-[13px] leading-relaxed text-[#D4D4D8]">{data.summary}</span>
            </motion.p>
          )}
        </AnimatePresence>
      </div>
      <Line axis="x" delay={at(0.2)} className="hidden lg:block h-px shrink-0" style={{ width: ARM, marginTop: CENTER_Y, background: LINE }} />

      {/* Branches, one after another */}
      <ul className="ml-3 lg:ml-0">
        {data.branches.map((branch, bi) => {
          const hue = HUE;
          const isOpen = openBranches.has(bi);
          const grow = BRANCHES_AT + bi * BRANCH_STEP;
          const leafBase = introOver ? 0.02 : leavesAt;
          return (
            <li
              key={bi}
              className="relative flex flex-col lg:flex-row lg:items-start"
              style={{ paddingLeft: ARM, paddingTop: ROW_PAD, paddingBottom: ROW_PAD }}
            >
              <Connector first={bi === 0} last={bi === branchCount - 1} delay={at(grow)} />
              <motion.button
                type="button"
                onClick={() => toggleBranch(bi)}
                aria-expanded={isOpen}
                title={branch.label}
                className="w-full lg:w-56 shrink-0 flex items-start gap-2 rounded-xl px-3 py-2.5 bg-[#1C1C21] hover:bg-[#232329] border transition-colors cursor-pointer"
                style={{ minHeight: NODE_H, borderColor: isOpen ? `${hue}99` : "transparent" }}
                {...nodeIn(at(grow + 0.12))}
              >
                <span className="w-2 h-2 rounded-full shrink-0 mt-1.5" style={{ background: hue }} />
                <span className="flex-1 line-clamp-2 text-left text-[13px] leading-5 font-semibold text-[#F4F4F5]">{branch.label}</span>
                <span className="text-[12px] leading-5 text-[#8B8B94] tabular-nums">{branch.leaves.length}</span>
                <ChevronRight className={`w-3.5 h-3.5 mt-[3px] text-[#8B8B94] shrink-0 transition-transform duration-200 ${isOpen ? "rotate-90" : ""}`} />
              </motion.button>

              <AnimatePresence>
                {isOpen && <Stub key="stub" delay={at(leafBase)} />}
                {isOpen && (
                  <motion.ul
                    key="leaves"
                    exit={{ opacity: 0, x: -6, transition: { duration: 0.15 } }}
                    className="ml-3 lg:ml-0 lg:-mt-2"
                  >
                    {branch.leaves.map((leaf, li) => {
                      const key = `${bi}-${li}`;
                      const leafOpen = openLeaf === key;
                      const leafGrow = leafBase + 0.08 + li * LEAF_STEP;
                      return (
                        <li key={key} className="relative" style={{ paddingLeft: ARM, paddingTop: ROW_PAD, paddingBottom: ROW_PAD }}>
                          <Connector first={li === 0} last={li === branch.leaves.length - 1} delay={at(leafGrow)} />
                          {(() => {
                            const opens = Boolean(leaf.detail || (leaf.link && onOpenLink));
                            return (
                              <motion.div
                                className={`w-full lg:w-72 rounded-xl border transition-colors ${opens ? "hover:border-[#3F3F46]" : ""} ${
                                  leafOpen ? "bg-[#17171B]" : "bg-[#111114] border-[#27272A]"
                                }`}
                                style={{ minHeight: NODE_H, borderColor: leafOpen ? `${hue}99` : undefined }}
                                {...nodeIn(at(leafGrow + 0.1))}
                              >
                                <button
                                  type="button"
                                  onClick={() => opens && setOpenLeaf(leafOpen ? null : key)}
                                  aria-expanded={opens ? leafOpen : undefined}
                                  className={`w-full text-left px-3 py-2.5 rounded-xl ${opens ? "cursor-pointer" : "cursor-default"}`}
                                >
                                  <span className="flex items-start justify-between gap-2">
                                    <span className="text-[13px] leading-5 text-[#E4E4E7]">{leaf.label}</span>
                                    {opens && (
                                      <ChevronRight
                                        className={`w-3.5 h-3.5 mt-[3px] text-[#8B8B94] shrink-0 transition-transform duration-200 ${leafOpen ? "rotate-90" : ""}`}
                                      />
                                    )}
                                  </span>
                                </button>
                                <AnimatePresence initial={false}>
                                  {leafOpen && (
                                    <motion.div
                                      className="overflow-hidden"
                                      initial={{ height: 0, opacity: 0 }}
                                      animate={{ height: "auto", opacity: 1 }}
                                      exit={{ height: 0, opacity: 0 }}
                                      transition={{ duration: 0.24, ease: EASE_OUT }}
                                    >
                                      <div className="mx-3 mb-3 pt-2 border-t border-[#2E2E35]">
                                        {leaf.detail && <p className="text-[13px] leading-relaxed text-[#D4D4D8]">{leaf.detail}</p>}
                                        {leaf.link && onOpenLink && (
                                          <button
                                            type="button"
                                            onClick={() => onOpenLink(leaf.link!)}
                                            className="group mt-2 inline-flex items-center gap-1 text-[13px] font-medium text-[#F4F4F5] underline underline-offset-4 decoration-[#52525B] hover:decoration-[#F4F4F5] cursor-pointer"
                                          >
                                            {LINK_LABEL(leaf.link)}
                                            <ChevronRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-[2px]" aria-hidden="true" />
                                          </button>
                                        )}
                                      </div>
                                    </motion.div>
                                  )}
                                </AnimatePresence>
                              </motion.div>
                            );
                          })()}
                        </li>
                      );
                    })}
                  </motion.ul>
                )}
              </AnimatePresence>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
