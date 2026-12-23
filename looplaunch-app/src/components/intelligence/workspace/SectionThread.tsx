"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import { ArrowRight, Clapperboard, ChevronRight, Copy, FileSpreadsheet, Trash2, UserRound } from "lucide-react";
import { isScriptSet, type ThreadTurn } from "@/lib/intelligence/plan";
import { proposalContent } from "@/lib/intelligence/script-change";
import { isContentRedirect, isScriptSetRequest, strategySuggestions } from "@/lib/intelligence/strategy-chat";
import type { AskSection, ChatMessage } from "@/lib/intelligence/types";
import { LoopyMascot } from "@/components/loopy/LoopyMascot";
import { LoopyTip } from "@/components/loopy/LoopyTip";
import LatticeLoader from "@/components/reactbits/LatticeLoader";
import { Magnetic } from "@/components/ui/Magnetic";
import { MiniTick } from "@/components/ui/MiniTick";
import { ProgressButton, type ProgressState } from "@/components/ui/ProgressButton";
import { Tip } from "@/components/ui/Tip";
import { AnswerBody } from "./AnswerBody";
import { AnswerBasis } from "./AnswerBasis";
import { sectionTitle } from "./display-font";
import { MARK, TINT } from "./plan-look";
import { ScriptChangeCard } from "./ScriptChangeCard";
import { EASE_OUT, THREAD_INTRO, THREAD_TITLE } from "./tabs";

interface SectionThreadProps {
  section: AskSection;
  turns: ThreadTurn[];
  /** How many messages were saved when the page opened: turns among them don't animate in */
  baseCount: number | null;
  /** The answer that just arrived types itself out */
  latestStreamingId: string | null;
  /** A question from this tab is being answered */
  isAsking: boolean;
  /** Any question is being answered: one at a time */
  busy: boolean;
  copiedId: string | null;
  onCopy: (answer: ChatMessage) => void;
  onAsk: (question: string) => void;
  /** The strategy has its scripts on the Content tab */
  hasScripts?: boolean;
  /** Opens the Content tab, with a question ready in its bar when there's one to carry over */
  onOpenContent?: (question?: string) => void;
  /** More than one week is written: the newest week's answers offer them all in one Excel file */
  excel?: { weeks: number; answerIds: string[]; state: ProgressState; onDownload: () => void };
  /** Deletes a question with Loopy's answer to it, or an answer saved without its question */
  onDelete?: (turn: ThreadTurn) => void;
  /** What a delete takes with it, read when the bin asks to confirm */
  deleteInfo?: (turn: ThreadTurn) => DeleteInfo | null;
  /** Content tab: the "Change Tuesday's script" chips, and the new-script cards they open */
  scriptChange?: ScriptChangeControls;
}

/** "Change Tuesday's script" (script-change.ts): the Content tab's only suggestions, and what its cards do */
export interface ScriptChangeControls {
  /** One per day that has a script, in plan order; none before the scripts are written */
  chips: string[];
  /** The answer an option is being written into */
  writingId: string | null;
  /** The answer whose option is being put into the plan */
  approvingId: string | null;
  /** Why an answer's last option couldn't be written, by answer */
  errors: Record<string, string>;
  onAnother: (answerId: string) => void;
  onApprove: (answerId: string, option: number) => void;
}

/** What deleting a question takes with it */
export interface DeleteInfo {
  /** Loopy's answers to it */
  answers: number;
  /** A later week in an answer: it leaves the Excel and Google Sheets download too */
  week?: { n: number; part: "plan" | "scripts" };
}

const turnKey = (turn: ThreadTurn) => turn.question?.id ?? turn.answer?.id ?? "";

/** 40px to tap on a phone or tablet, 32px beside a mouse */
const TAP = "size-10 pointer-fine:sm:size-8";

/** The bin, on every question (and on an answer saved without one). Always shown: phones have no hover. */
function DeleteButton({ what, open, wait, controls, onClick, buttonRef }: {
  /** On a question it sits on the question's violet fill, so it takes that fill's shades */
  what: "question" | "answer";
  open: boolean;
  /** Why it can't delete yet */
  wait?: string;
  controls: string;
  onClick: () => void;
  buttonRef: React.Ref<HTMLButtonElement>;
}) {
  const label = what === "question" ? "Delete question" : "Delete answer";
  const onAsk = what === "question";
  const look = wait
    ? `${onAsk ? "text-muted" : "text-faint"} cursor-not-allowed`
    : open
      ? `${onAsk ? "bg-ask-hover" : "bg-hover"} text-ink cursor-pointer`
      : // On the violet fill the softer red holds its contrast (5.5:1 dark, 4.1:1 light; plain red drops to 3.6)
        `${onAsk ? "text-soft hover:bg-ask-hover hover:text-danger-soft" : "text-muted hover:bg-hover hover:text-danger"} active:scale-90 cursor-pointer`;
  return (
    <Tip label={wait ?? label}>
      <button
        ref={buttonRef}
        type="button"
        onClick={wait ? undefined : onClick}
        aria-label={wait ? `${label}. ${wait}` : label}
        aria-disabled={wait ? true : undefined}
        aria-expanded={wait ? undefined : open}
        aria-controls={open ? controls : undefined}
        className={`${TAP} -my-2.5 pointer-fine:sm:-my-1.5 shrink-0 rounded-full flex items-center justify-center transition touch-manipulation outline-none focus-visible:ring-2 focus-visible:ring-ink ${look}`}
      >
        <Trash2 className="w-4 h-4" aria-hidden="true" />
      </button>
    </Tip>
  );
}

/** Asked in place of a browser confirm: what goes, and Delete or Cancel. Escape cancels. */
function ConfirmDelete({ id, title, note, onDelete, onCancel, className = "", placeClassName = "" }: {
  id: string;
  title: string;
  note?: string;
  onDelete: () => void;
  onCancel: () => void;
  /** The panel itself */
  className?: string;
  /** Where the panel sits in what holds it */
  placeClassName?: string;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  // Focus lands on Cancel, so a second Enter can't delete by accident
  useEffect(() => cancelRef.current?.focus({ preventScroll: true }), []);
  return (
    <motion.div
      id={id}
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={{ duration: 0.22, ease: EASE_OUT }}
      className={`overflow-hidden ${placeClassName}`}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <div role="group" aria-labelledby={`${id}-title`} className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${className}`}>
        <div className="min-w-0">
          <p id={`${id}-title`} className="text-[14px] leading-snug font-medium text-ink">
            {title}
          </p>
          {note && <p className="mt-0.5 text-[13px] leading-snug text-soft text-pretty">{note}</p>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onDelete}
            className="inline-flex items-center gap-1.5 h-10 pointer-fine:sm:h-8 px-3.5 rounded-full bg-danger-bg text-danger text-[13px] font-semibold hover:ring-1 hover:ring-danger-line active:scale-[0.97] transition cursor-pointer touch-manipulation outline-none focus-visible:ring-2 focus-visible:ring-ink"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            Delete
          </button>
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            className="inline-flex items-center h-10 pointer-fine:sm:h-8 px-3.5 rounded-full text-body text-[13px] font-medium hover:bg-hover hover:text-ink active:scale-[0.97] transition cursor-pointer touch-manipulation outline-none focus-visible:ring-2 focus-visible:ring-ink"
          >
            Cancel
          </button>
        </div>
      </div>
    </motion.div>
  );
}

/** What the confirm asks, from what the delete takes with it. */
function confirmText(turn: ThreadTurn, info: DeleteInfo | null): { title: string; note?: string } {
  const answers = info?.answers ?? (turn.answer ? 1 : 0);
  const title = !turn.question
    ? "Delete this answer from Loopy?"
    : answers === 0
      ? "Delete this question?"
      : answers === 1
        ? "Delete this question and Loopy's answer?"
        : `Delete this question and Loopy's ${answers} answers?`;
  const week = info?.week;
  return { title, note: week ? `Week ${week.n}'s ${week.part} ${week.part === "scripts" ? "leave" : "leaves"} your Excel and Google Sheets download too.` : undefined };
}

const FOLD = { height: 0, opacity: 0, transition: { duration: 0.3, ease: EASE_OUT } };
const SWAP = { opacity: 0, transition: { duration: 0 } };
/**
 * How a pair leaves the thread: one being deleted folds away, gap and all; one whose ids change (a new
 * question replaced by its saved copy when the answer comes) just goes, as its saved copy comes in.
 */
const leave = (key: string) => ({ leave: (deleting: Set<string>) => (deleting.has(key) ? FOLD : SWAP) });

/**
 * A question with its answer and the gap after them. Deleted, it folds away; if the delete fails, it
 * folds back in. It clips what's inside only while it folds, so nothing in an answer is cut otherwise.
 */
function Pair({ id, deleting, children }: { id: string; deleting: Set<string>; children: React.ReactNode }) {
  const isPresent = useIsPresent();
  const [folding, setFolding] = useState(() => deleting.has(id));
  if (!isPresent && !folding) setFolding(true);
  return (
    <motion.div
      custom={deleting}
      variants={leave(id)}
      exit="leave"
      initial={folding ? { height: 0, opacity: 0 } : false}
      animate={{ height: "auto", opacity: 1, transition: { duration: 0.3, ease: EASE_OUT } }}
      onAnimationComplete={() => {
        if (isPresent) setFolding(false);
      }}
      className={`pb-12 sm:pb-16 ${folding ? "overflow-hidden" : ""}`}
    >
      {children}
    </motion.div>
  );
}

/**
 * Questions worth asking next. On Strategy: only the big decisions (strategy-chat.ts). On Content
 * (the founder, 2026-12-23): only "Change Tuesday's script", one per day that has a script, and
 * nothing before the scripts are written (the slider writes them).
 */
function suggestions(section: AskSection, turns: ThreadTurn[], scriptChips: string[]): string[] {
  if (section === "content") return scriptChips;
  const asked = turns.flatMap((t) => (t.question ? [t.question.content] : []));
  const followUps = turns.at(-1)?.answer?.followUpQuestions ?? [];
  return strategySuggestions(followUps, asked);
}

function Chips({ items, onAsk, busy, label }: { items: string[]; onAsk: (q: string) => void; busy: boolean; label: string }) {
  return (
    <div>
      <span className="block text-[14px] text-body font-medium mb-2">{label}</span>
      <div className="flex flex-wrap gap-2">
        {items.map((q, i) => (
          <button
            key={q}
            type="button"
            onClick={() => onAsk(q)}
            disabled={busy}
            style={{ "--d": `${0.15 + i * 0.05}s` } as React.CSSProperties}
            className="group ll-rise text-[13px] min-h-9 px-3.5 py-1.5 rounded-full bg-field hover:bg-hover text-body hover:text-ink active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed transition flex items-center gap-1 cursor-pointer text-left"
          >
            <span>{q}</span>
            <ChevronRight
              className="w-3.5 h-3.5 opacity-50 shrink-0 transition-transform duration-200 group-hover:translate-x-[3px] group-disabled:translate-x-0"
              aria-hidden="true"
            />
          </button>
        ))}
      </div>
    </div>
  );
}

/** Under "you can ask me about that in the Content section": goes there with their question ready to send. */
function OpenContent({ question, hasScripts, follow, onOpen }: { question?: string; hasScripts: boolean; follow: boolean; onOpen: (question?: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  // It has just arrived under the question, which sits right above the message bar: bring the button out from behind it
  useEffect(() => {
    if (follow) ref.current?.scrollIntoView({ behavior: reduce ? "instant" : "smooth", block: "nearest" });
  }, [follow, reduce]);
  // Asking for the whole set before it's written: the slider does that, so there's nothing to carry over
  const carry = question && (hasScripts || !isScriptSetRequest(question)) ? question : undefined;
  return (
    <div ref={ref} className="mt-4 scroll-mb-40">
      <Magnetic>
        <button
          type="button"
          onClick={() => onOpen(carry)}
          className="group inline-flex items-center gap-2 min-h-10 pl-3.5 pr-4 rounded-full text-[14px] font-semibold active:scale-[0.97] transition-transform cursor-pointer touch-manipulation outline-none focus-visible:ring-2 focus-visible:ring-ink"
          style={{ background: TINT.pink, color: MARK.pink }}
        >
          <Clapperboard className="w-4 h-4 shrink-0" aria-hidden="true" />
          {carry ? "Ask it in Content" : "Open Content"}
          <ArrowRight className="w-4 h-4 shrink-0 transition-transform duration-200 group-hover:translate-x-[3px]" aria-hidden="true" />
        </button>
      </Magnetic>
    </div>
  );
}

/**
 * One tab's own questions and Loopy's answers, under the tab's content. Each question is a violet
 * "You" bubble on the right, like a sent message, with Loopy's answer in a full-width box a clear gap
 * under it and a much wider gap before the next pair, so which words are theirs and which are Loopy's
 * never mixes, in either theme (the founder, 2026-12-22: two greys read as one). Every question has a
 * bin that deletes it with its answer, after an inline "are you sure".
 */
export function SectionThread({
  section,
  turns,
  baseCount,
  latestStreamingId,
  isAsking,
  busy,
  copiedId,
  onCopy,
  onAsk,
  hasScripts = false,
  onOpenContent,
  excel,
  onDelete,
  deleteInfo,
  scriptChange,
}: SectionThreadProps) {
  const lastAnswered = turns.findLastIndex((t) => t.answer);
  const last = turns.at(-1);
  const next = suggestions(section, turns, scriptChange?.chips ?? []);
  const chipLabel = (first: boolean) => (section === "content" ? "Change a script" : first ? "Start with" : "Ask Loopy next");
  const uid = useId();

  // The option each new-script card shows, with how many it had then: a new option arriving shows itself
  const [shownOption, setShownOption] = useState<Record<string, { i: number; of: number }>>({});
  const optionShown = (answer: ChatMessage) => {
    const change = answer.scriptChange!;
    const pick = shownOption[answer.id];
    return change.approved ?? (pick && pick.of === change.options.length ? pick.i : change.options.length - 1);
  };
  // Copy takes the option on show
  const copy = (answer: ChatMessage) =>
    onCopy(answer.scriptChange && answer.scriptChange.options.length > 0 ? { ...answer, content: proposalContent(answer.scriptChange, optionShown(answer)) } : answer);

  // The pair whose bin is asking "are you sure", with what it asks
  const [confirming, setConfirming] = useState<{ key: string; title: string; note?: string } | null>(null);
  // Pairs on their way out (they fold away), and any that came back because the delete failed (they fold back in)
  const [deleting, setDeleting] = useState<Set<string>>(() => new Set());
  const [announce, setAnnounce] = useState("");
  const bins = useRef(new Map<string, HTMLButtonElement>());
  const titleRef = useRef<HTMLHeadingElement>(null);

  const askToDelete = (turn: ThreadTurn) => {
    const key = turnKey(turn);
    if (confirming?.key === key) return setConfirming(null);
    setConfirming({ key, ...confirmText(turn, deleteInfo?.(turn) ?? null) });
  };
  const cancel = (key: string) => {
    setConfirming(null);
    bins.current.get(key)?.focus({ preventScroll: true });
  };
  const confirmDelete = (turn: ThreadTurn) => {
    const key = turnKey(turn);
    setConfirming(null);
    setDeleting((d) => new Set(d).add(key));
    setAnnounce(turn.question ? "Question and answer deleted" : "Answer deleted");
    onDelete?.(turn);
    // Its bin is gone: keep the keyboard in the thread
    titleRef.current?.focus({ preventScroll: true });
  };
  const binFor = (key: string) => (el: HTMLButtonElement | null) => {
    if (el) bins.current.set(key, el);
    else bins.current.delete(key);
  };

  return (
    <section aria-labelledby={`thread-title-${section}`} className="mt-10 @2xl:mt-12">
      <h2 id={`thread-title-${section}`} ref={titleRef} tabIndex={-1} className={`${sectionTitle} outline-none`}>
        {THREAD_TITLE[section]}
      </h2>
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>

      {turns.length === 0 && (
        <div className="mt-2">
          <p className="mb-4 max-w-[64ch] text-[15px] leading-relaxed text-soft text-pretty">{THREAD_INTRO[section]}</p>
          {next.length > 0 && <Chips items={next} onAsk={onAsk} busy={busy} label={chipLabel(true)} />}
        </div>
      )}
      {/* Always there, so the last pair deleted can still fold away */}
      <div className="mt-4 empty:hidden">
          <AnimatePresence initial={false} custom={deleting}>
          {turns.map((turn, i) => {
            const answer = turn.answer;
            const key = turnKey(turn);
            const animateIn = baseCount === null || turn.index >= baseCount;
            const pending = !answer && isAsking && i === turns.length - 1;
            const change = answer?.scriptChange;
            const writing = Boolean(change && scriptChange?.writingId === answer!.id);
            const asking = confirming?.key === key ? confirming : null;
            const confirmId = `${uid}-confirm-${i}`;
            const bin = onDelete && (
              <DeleteButton
                what={turn.question ? "question" : "answer"}
                open={Boolean(asking)}
                wait={pending ? "Loopy is still answering this" : writing ? "Loopy is still writing this script" : undefined}
                controls={confirmId}
                onClick={() => askToDelete(turn)}
                buttonRef={binFor(key)}
              />
            );
            const confirm = (
              <AnimatePresence initial={false}>
                {asking && (
                  <ConfirmDelete
                    key="confirm"
                    id={confirmId}
                    title={asking.title}
                    note={asking.note}
                    onDelete={() => confirmDelete(turn)}
                    onCancel={() => cancel(key)}
                    // Under the question, on the page's own surface: it's the app asking, not part of their message
                    className={turn.question ? "mt-2 rounded-[12px] bg-surface border border-line px-4 py-3" : "mt-3 border-t border-line pt-3"}
                    placeClassName={turn.question ? "self-stretch sm:self-end sm:max-w-[min(80%,44rem)]" : ""}
                  />
                )}
              </AnimatePresence>
            );
            return (
              <Pair key={key} id={key} deleting={deleting}>
              <motion.article
                initial={animateIn ? { opacity: 0, y: 12 } : false}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.32, ease: EASE_OUT }}
              >
                {turn.question && (
                  // Their question as a sent message: their own violet fill, on the right, with "You" on it,
                  // while Loopy's answer is the plain full-width surface below
                  <div className="flex flex-col items-end">
                    <div className="max-w-[88%] sm:max-w-[min(80%,44rem)] rounded-[12px] bg-ask pl-4 pr-2 pt-2.5 pb-3.5 sm:pl-5 sm:pr-2.5">
                      <div className="flex items-center justify-between gap-4 h-6">
                        <span className="flex items-center gap-1.5 text-[13px] font-semibold text-purple-mark">
                          <UserRound className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          You
                        </span>
                        {bin}
                      </div>
                      <h3 className="mt-1 pr-2 sm:pr-2.5 text-[16px] leading-snug font-semibold text-ink whitespace-pre-wrap text-pretty [overflow-wrap:anywhere]">
                        {turn.question.content}
                      </h3>
                    </div>
                    {confirm}
                  </div>
                )}
                {/* Loopy's answer in its own box, a clear gap under the question */}
                <div className={`rounded-[12px] bg-surface p-5 sm:p-6 ${turn.question ? "mt-5" : ""}`}>
                {answer ? (
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-2">
                        <LoopyMascot size={22} mood={animateIn ? "cheer" : "still"} lazy />
                        <span className="text-[14px] font-semibold text-ink">Loopy</span>
                      </span>
                      <span className="flex items-center gap-1">
                        {answer.timestamp && (
                          <time dateTime={answer.timestamp} className="text-[12px] text-muted tabular-nums mr-1">
                            {new Date(answer.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                          </time>
                        )}
                        <Tip label="Copy answer">
                          <button
                            type="button"
                            onClick={() => copy(answer)}
                            aria-label={copiedId === answer.id ? "Copied" : "Copy answer"}
                            className="w-8 h-8 rounded-full flex items-center justify-center text-muted hover:text-ink hover:bg-field active:scale-90 transition cursor-pointer"
                          >
                            {copiedId === answer.id ? <MiniTick size={16} /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                          </button>
                        </Tip>
                        {/* An answer saved without its question has the bin itself */}
                        {!turn.question && bin && <span className="flex -mr-1">{bin}</span>}
                      </span>
                    </div>
                    {!turn.question && confirm}
                    <div className="mt-3">
                      {/* Scripts written in chat on another tab (before 2026-12-13): the ones to film are on the Content tab */}
                      {section !== "content" && isScriptSet(answer.content) && (
                        <div className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-[8px] bg-raised px-4 py-3">
                          <p className="flex gap-2.5 text-[14px] leading-snug text-body">
                            <Clapperboard className="w-4 h-4 mt-0.5 shrink-0 text-muted" aria-hidden="true" />
                            <span>
                              {hasScripts
                                ? "Loopy wrote these in chat, before scripts had their own tab. The scripts to film are on the Content tab, and every tab uses those."
                                : "Loopy wrote these in chat. When you write your scripts on the Content tab, Loopy keeps these videos."}
                            </span>
                          </p>
                          {onOpenContent && (
                            <button
                              type="button"
                              onClick={() => onOpenContent()}
                              className="shrink-0 self-start sm:self-auto inline-flex items-center gap-1 text-[14px] font-medium text-ink hover:underline underline-offset-4 cursor-pointer"
                            >
                              Open Content
                              <ChevronRight className="w-4 h-4" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      )}
                      {/* A new script for one day: laid out like the Content tab's scripts, with "Use this script" */}
                      {change ? (
                        <ScriptChangeCard
                          change={change}
                          shown={optionShown(answer)}
                          onShow={(i) => setShownOption((s) => ({ ...s, [answer.id]: { i, of: change.options.length } }))}
                          writing={writing}
                          approving={scriptChange?.approvingId === answer.id}
                          busy={busy}
                          error={scriptChange?.errors[answer.id]}
                          onAnother={() => scriptChange?.onAnother(answer.id)}
                          onApprove={(option) => scriptChange?.onApprove(answer.id, option)}
                        />
                      ) : (
                      <>
                      {/* Loopy's tip sits on the newest real answer, not on a reply to "ok" or a "that's in Content" */}
                      {i === lastAnswered && answer.queryIntent !== "small_talk" && !isContentRedirect(answer) && <LoopyTip key={answer.id} content={answer.content} seed={answer.id} />}
                      <AnswerBody content={answer.content} animate={answer.id === latestStreamingId} />
                      {isContentRedirect(answer) && onOpenContent ? (
                        <OpenContent question={turn.question?.content} hasScripts={hasScripts} follow={answer.id === latestStreamingId} onOpen={onOpenContent} />
                      ) : (
                        <AnswerBasis message={answer} />
                      )}
                      </>
                      )}
                      {excel && excel.answerIds.includes(answer.id) && (
                        <div className="mt-4">
                          <ProgressButton
                            state={excel.state}
                            label={`Download ${excel.weeks === 2 ? "both" : `all ${excel.weeks}`} weeks in Excel`}
                            busyLabel="Making your Excel file…"
                            doneLabel="Downloaded"
                            icon={<FileSpreadsheet className="w-4 h-4 text-soft" aria-hidden="true" />}
                            onClick={excel.onDownload}
                            seconds={1}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                ) : pending ? (
                  <div className="flex items-center gap-3 text-soft" aria-live="polite">
                    <LoopyMascot size={28} mood="float" lazy />
                    <LatticeLoader label="Loopy is working on your answer" pattern="orbit" fontSize={14} />
                  </div>
                ) : (
                  <p className="text-[14px] text-soft">
                    This one didn&apos;t get an answer.{" "}
                    {turn.question && (
                      <button
                        type="button"
                        onClick={() => onAsk(turn.question!.content)}
                        disabled={busy}
                        className="text-ink underline underline-offset-4 decoration-faint hover:decoration-ink disabled:opacity-50 cursor-pointer"
                      >
                        Ask again
                      </button>
                    )}
                  </p>
                )}
                </div>
              </motion.article>
              </Pair>
            );
          })}
          </AnimatePresence>
          {last?.answer && !isAsking && next.length > 0 && <Chips items={next} onAsk={onAsk} busy={busy} label={chipLabel(false)} />}
      </div>
      <div id={`thread-end-${section}`} className="scroll-mb-40" />
    </section>
  );
}
