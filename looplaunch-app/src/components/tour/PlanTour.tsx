"use client";

import { useIsWide, useMenuDocked } from "@/components/intelligence/menu-docked";
import { dayLabel } from "@/lib/intelligence/plan";
import type { AnalysisSection, PlanDay } from "@/lib/intelligence/types";
import { Tour, type TourStep } from "./Tour";

interface PlanTourProps {
  ready: boolean;
  companyName: string;
  hasScripts: boolean;
  /** The next day to do, for the last card */
  nextDay?: PlanDay;
  onTab: (tab: AnalysisSection) => void;
}

/** Loopy shows a new account around its first plan: every tab, the downloads and the menu, then back to day 1. */
export function PlanTour({ ready, companyName, hasScripts, nextDay, onTab }: PlanTourProps) {
  const wide = useIsWide();
  const [docked, setDocked] = useMenuDocked();
  const on = (tab: AnalysisSection) => () => onTab(tab);

  const steps: TourStep[] = [
    {
      id: "hello",
      title: `Your plan for ${companyName}`,
      text: "Let me show you where everything is and what it's for. It takes about a minute.",
    },
    {
      id: "tabs",
      target: "[data-tour-bar]",
      title: "Five parts to your plan",
      text: "Strategy is what to do. Mind map is all of it in one picture. Content is what to film. More for your posts has tools for posting and your Instagram score. Research is what I found on Google.",
      enter: on("strategy"),
    },
    {
      id: "idea",
      target: '[aria-labelledby="big-idea"]',
      title: "The big idea",
      text: "The one thought your whole plan is built on. Keep it in mind when you write, film or talk to buyers.",
      enter: on("strategy"),
    },
    {
      id: "week",
      target: '[aria-labelledby="week-title"]',
      title: "Your week, day by day",
      text: "Pick a day to see its steps, how long it takes and why it matters. Mark it done when you finish.",
      enter: on("strategy"),
    },
    {
      id: "track",
      target: "#strategy-track",
      title: "The number to watch",
      text: "How you'll know the plan is working, and the sign that it's time to change it.",
      enter: on("strategy"),
    },
    {
      id: "stop-start",
      target: "#strategy-stop-start",
      title: "What to stop and start",
      text: "What to drop this week, and what to do instead.",
      enter: on("strategy"),
    },
    {
      id: "ask",
      target: '[data-tour="ask"]',
      title: "Ask me anything",
      text: "Buyers, prices, competitors or the plan itself. I answer from the research on this business. The bin on a question deletes it with my answer.",
      enter: on("strategy"),
    },
    {
      id: "map",
      target: 'section[aria-label="Mind map"]',
      middle: true,
      title: "Your plan in one picture",
      text: "Open any box to read it. From there you can jump to its place in the plan.",
      enter: on("mindmap"),
    },
    ...(hasScripts
      ? [
          {
            id: "checklist",
            target: '[aria-labelledby="checklist-title"]',
            title: "Your filming list",
            text: "Every Reel and the day to post it. Tap a status to move it along, from to film to posted.",
            enter: on("content"),
          },
          {
            id: "script",
            target: 'article[id^="script-"]',
            title: "Scripts, ready to film",
            text: "What to say, what to film and the words on screen. Don't like the opening? Try other hooks.",
            enter: on("content"),
          },
        ]
      : [
          {
            id: "write",
            target: '[aria-labelledby="scripts-title"]',
            title: "Reels, written for you",
            text: "Slide this and I write 4 to 6 Reels for your plan: the opening, what to say, what to film and a caption.",
            enter: on("content"),
          },
        ]),
    // Their own tab since 2026-12-23, tools first as on the tab. The ids stay: the tour drops a step whose id changes.
    {
      id: "tools",
      target: '[aria-labelledby="tools-title"]',
      title: "More for your posts",
      text: "The best time to post, news to post about and the words people search.",
      enter: on("post"),
    },
    {
      id: "profile",
      target: '[aria-labelledby="profile-title"]',
      title: "Your Instagram, scored",
      text: "Add a screenshot of your Instagram profile. I check it's you, score it out of 100 and rewrite the parts that lose points.",
      enter: on("post"),
    },
    {
      id: "research",
      target: "#panel-research > div > :first-child",
      title: "What I found on Google",
      text: "What buyers ask, the ads running in your market and who you're up against.",
      enter: on("research"),
    },
    {
      id: "download",
      target: '[data-tour="download"]',
      title: "Take it with you",
      text: "Save the plan as a PDF, or as a file for Excel or Google Sheets.",
      enter: on("strategy"),
    },
    {
      id: "menu",
      // Wide screens have room to show the menu open; on a phone it would cover the page
      target: wide ? "#analysis-menu" : '[aria-controls="analysis-menu"]',
      title: "Everything else is in the menu",
      text: "Your downloads, More for your posts, your History and a new analysis.",
      enter: () => {
        onTab("strategy");
        if (wide) setDocked(true);
      },
      leave: () => {
        if (wide && !docked) setDocked(false);
      },
    },
    {
      id: "end",
      target: '[aria-labelledby="week-title"]',
      title: nextDay ? `Now start with ${dayLabel(nextDay)}` : "That's the tour",
      text: nextDay ? `${nextDay.title}. You can take this tour again from your account menu.` : "You can take it again from your account menu.",
      enter: on("strategy"),
    },
  ];

  return <Tour id="plan" ready={ready} steps={steps} doneLabel="Start my plan" />;
}
