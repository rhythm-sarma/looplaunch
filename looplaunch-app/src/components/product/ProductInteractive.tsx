"use client";

import { useEffect, useState } from "react";

/** Enables staggered scroll entrances on product pages after mount without blocking SSR text. */
export function ProductMotionObserver() {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>(".lp");
    if (!root) return;
    const targets = [...root.querySelectorAll<HTMLElement>("main > section:not(:first-child) :is(h2, .lp-panel, .lp-stat, .lp-shot, .lp-stage, .lp-table-wrap, .lp-close-box)")];
    if (!targets.length) return;

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.setAttribute("data-in", "");
          io.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.04 }
    );

    targets.forEach((el, idx) => {
      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.95) {
        el.setAttribute("data-in", "");
      } else {
        el.style.transitionDelay = `${(idx % 4) * 55}ms`;
        io.observe(el);
      }
    });

    root.setAttribute("data-lp-ready", "");
    return () => io.disconnect();
  }, []);

  return null;
}

/* ─── Interactive Ask Loopy Preview (used on /virtual-cmo and /how-it-works) ─── */

const QUESTIONS = [
  {
    id: "ads",
    label: "Who bids on our name?",
    confidence: "High confidence · Ads Transparency Center",
    lede: "Two direct competitors run search ads on your brand name. You currently run zero.",
    rows: [
      { title: "Parcel Beans", tag: "3 active ads", tone: "yellow" as const, note: "Headline directly compares price against your flagship plan." },
      { title: "Driftwood Roasters", tag: "2 active ads", tone: "yellow" as const, note: "Promises 48-hour roast-to-door delivery on category keywords." },
      { title: "Your brand", tag: "0 ads", tone: "muted" as const, note: "No branded search defense running right now." },
    ],
    foot: "Next move: protect your own brand keyword first, then publish one honest comparison page.",
  },
  {
    id: "angle",
    label: "Why aren't our posts converting?",
    confidence: "High confidence · Website + Search Intel",
    lede: "Your site explains how you make it, while buyers search for delivery speed and pricing clarity.",
    rows: [
      { title: "What your site leads with", tag: "Today", tone: "muted" as const, note: "Generic quality adjectives every competitor already uses." },
      { title: "What buyers ask Google", tag: "Intent", tone: "green" as const, note: "“How fresh is it when it arrives?” and “Is subscription lock-in required?”" },
      { title: "Angle to own", tag: "This week", tone: "purple" as const, note: "Lead with the exact roast-to-ship timestamp and zero lock-in trial." },
    ],
    foot: "Grounded in crawled homepage copy and top People Also Ask queries.",
  },
  {
    id: "channel",
    label: "Which channel goes first?",
    confidence: "High confidence · Market Signals",
    lede: "Capture existing search demand first before fighting high-frequency daily content feeds.",
    rows: [
      { title: "Branded search + FAQ page", tag: "Priority 1", tone: "green" as const, note: "Captures buyers already typing your name and comparing options." },
      { title: "Short-form proof clips", tag: "Priority 2", tone: "yellow" as const, note: "3 daylight product clips answering the top buyer objection." },
      { title: "Broad awareness ads", tag: "Hold", tone: "muted" as const, note: "Wait until organic proof hooks win first." },
    ],
    foot: "Ranked by speed to payback for a founder with 45–60 minutes a day.",
  },
  {
    id: "compete",
    label: "How do we beat a bigger rival?",
    confidence: "High confidence · Competitor Audit",
    lede: "Don't outspend them on broad keywords. Win the specific wedge they ignore.",
    rows: [
      { title: "Where they win", tag: "Scale", tone: "muted" as const, note: "Wide SKU catalog, broad discounts, slow generalized support." },
      { title: "Where you win", tag: "Wedge", tone: "green" as const, note: "Single clear use case, visible founder proof, faster personal turnaround." },
      { title: "7-day action", tag: "Ship now", tone: "purple" as const, note: "Replace 5 vague posts with 1 comparison page and 2 buyer proof reels." },
    ],
    foot: "Every strategic call links back to observed competitor evidence.",
  },
];

const PILL_CLASS = {
  green: "lp-pill lp-pill--green",
  yellow: "lp-pill lp-pill--yellow",
  purple: "lp-pill lp-pill--purple",
  muted: "lp-pill lp-pill--muted",
};

export function AskLoopyPreview() {
  const [selectedId, setSelectedId] = useState(QUESTIONS[0].id);
  const active = QUESTIONS.find((q) => q.id === selectedId) ?? QUESTIONS[0];

  return (
    <div>
      <div className="lp-tabs" role="group" aria-label="Sample questions for Loopy">
        {QUESTIONS.map((q) => (
          <button
            key={q.id}
            type="button"
            className="lp-tab"
            aria-pressed={q.id === active.id}
            onClick={() => setSelectedId(q.id)}
          >
            {q.label}
          </button>
        ))}
      </div>

      <div className="lp-ui mt-5" data-ui aria-live="polite">
        <div className="lp-ui__head">
          <b>Loopy · Virtual CMO response</b>
          <span>{active.confidence}</span>
        </div>
        <p className="mt-4 text-[17px] leading-snug text-[#f4f4f5]">{active.lede}</p>
        <ul className="lp-ui__list">
          {active.rows.map((row) => (
            <li key={row.title} className="lp-ui__item">
              <div className="lp-ui__row">
                <strong className="font-semibold text-[#f4f4f5]">{row.title}</strong>
                <span className={PILL_CLASS[row.tone]}>{row.tag}</span>
              </div>
              <p className="mt-1.5 text-[14px] text-[#a1a1aa]">{row.note}</p>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[13px] text-[#a1a1aa]">{active.foot}</p>
      </div>
    </div>
  );
}

/* ─── Interactive Industry Playbook (used on /who-it-serves) ─── */

const PLAYBOOKS = [
  {
    id: "fashion",
    label: "Fashion & Apparel",
    trap: "Brands post studio lookbooks with zero fabric, fit, sizing, or ordering clarity, then wonder why DMs stay quiet.",
    audits: "Loopy checks how similar apparel brands position price vs. craft, what Google Shopping results show, and which fit questions shoppers actually search.",
    stop: "Stop posting muted moodboards without fabric feel, model height, or price context.",
    start: "Start filming daylight try-ons on real frames with exact sizing and dispatch timing.",
    week: "Day 1: Audit top 3 PDP objections. Day 3: Shoot 2 natural-light fit reels. Day 5: Pin a clear sizing & care highlight.",
  },
  {
    id: "food",
    label: "Food & Beverage",
    trap: "Every competitor says “fresh, tasty, authentic,” leaving buyers zero reason to switch from whichever brand is cheapest on a marketplace.",
    audits: "Loopy compares your direct store against marketplace listings and local search results, and pulls seasonal demand peaks from Google Trends.",
    stop: "Stop repeating generic taste adjectives any snack or beverage brand could claim.",
    start: "Start showing order packing, ingredient sourcing, and exact occasions people buy for (gifting, office, travel).",
    week: "Day 1: Fix hero promise around one specific occasion. Day 3: Film a real batch-pack clip. Day 6: Publish a direct-order bundle.",
  },
  {
    id: "beauty",
    label: "Beauty & Skincare",
    trap: "Founders list hero ingredients without connecting them to a buyer's specific skin concern, routine step, or realistic timeline.",
    audits: "Loopy pulls the exact “People Also Ask” questions buyers type before buying actives, and tracks which competitor ads promise fast vs. safe results.",
    stop: "Stop listing percentage actives without explaining who shouldn't use them or how they layer.",
    start: "Start publishing plain-language routine clips answering one real search question per video.",
    week: "Day 1: Answer top 5 Google buyer questions on product pages. Day 4: Record a 30-second routine demo in natural light.",
  },
  {
    id: "saas",
    label: "Tech & SaaS",
    trap: "Landing pages describe features in abstract jargon while established rivals bid on category comparisons and alternative searches.",
    audits: "Loopy crawls your pricing and product pages, surfaces up to 10 direct/indirect SaaS competitors, and inspects live search ads and Ad Library activity.",
    stop: "Stop hiding pricing context and chasing broad top-of-funnel keywords bigger incumbents already dominate.",
    start: "Start shipping comparison pages, clear use-case positioning, and focused answers to high-intent buyer searches.",
    week: "Day 1: Rewrite hero around the job your buyer replaces. Day 3: Draft 1 “You vs. Top Rival” page. Day 6: Track qualified demo signups.",
  },
  {
    id: "local",
    label: "Education & Local Services",
    trap: "Businesses rely on referrals or sporadic social posts while local buyers search Google by city and pick whoever looks clearest first.",
    audits: "Loopy scopes Google searches to your actual city and country, inspects local competitors, and surfaces neighborhood search questions.",
    stop: "Stop writing broad national tips when your buyers search locally by city, neighborhood, or cohort.",
    start: "Start answering local buyer questions directly and turning real student or client outcomes into proof.",
    week: "Day 1: Align headline with city and outcome. Day 4: Turn 3 real client questions into short videos. Day 7: Measure direct inquiries.",
  },
];

export function IndustryPlaybookExplorer() {
  const [selectedId, setSelectedId] = useState(PLAYBOOKS[0].id);
  const current = PLAYBOOKS.find((p) => p.id === selectedId) ?? PLAYBOOKS[0];

  return (
    <div>
      <div className="lp-tabs" role="tablist" aria-label="Industries served by Loop Launch">
        {PLAYBOOKS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`tab-${item.id}`}
            aria-controls={`panel-${item.id}`}
            aria-selected={item.id === current.id}
            className="lp-tab"
            onClick={() => setSelectedId(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div
        id={`panel-${current.id}`}
        role="tabpanel"
        aria-labelledby={`tab-${current.id}`}
        className="lp-playbook"
      >
        <div className="flex flex-col gap-3 md:flex-row md:items-baseline md:justify-between">
          <h3 className="lp-h3">{current.label}</h3>
          <span className="text-sm text-[#a78bfa]"> {/* taste-skill-ignore */}
            Sample virtual CMO focus
          </span>
        </div>

        <p className="mt-3 text-[#a1a1aa]">
          <strong className="text-[#f4f4f5] font-medium">Common trap:</strong> {current.trap}
        </p>
        <p className="mt-2 text-[#a1a1aa]">
          <strong className="text-[#f4f4f5] font-medium">What Loopy checks first:</strong> {current.audits}
        </p>

        <div className="lp-playbook__grid">
          <div className="lp-playbook__col">
            <h4>Stop</h4>
            <p>{current.stop}</p>
          </div>
          <div className="lp-playbook__col">
            <h4>Start</h4>
            <p>{current.start}</p>
          </div>
          <div className="lp-playbook__col">
            <h4>This week</h4>
            <p>{current.week}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
