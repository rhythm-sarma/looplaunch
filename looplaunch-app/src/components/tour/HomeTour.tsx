"use client";

import { Tour, type TourStep } from "./Tour";

const THEME: TourStep = {
  id: "theme",
  target: 'header button[aria-label^="Switch to"]',
  title: "Light or dark",
  text: "Switch whenever you like. I'll remember it on this device.",
};
const HISTORY: TourStep = {
  id: "history",
  target: 'header a[href="/history"]',
  title: "Nothing gets lost",
  text: "History keeps every analysis you run, with its plan and the questions you asked.",
};
const ACCOUNT: TourStep = {
  id: "account",
  target: 'header button[aria-label="Your account"]',
  title: "Your account",
  text: "Your profile and settings are in here. So is this tour, if you want to see it again.",
};

/** Home before the first analysis: what to do, and what comes back. */
const FIRST_RUN: TourStep[] = [
  {
    id: "start",
    target: '[aria-labelledby="connect-title"]',
    title: "Start with a website",
    text: "Type one in, yours or a competitor's. I read it, look up its market on Google and write a 7-day plan.",
  },
  {
    id: "setup",
    target: '[aria-labelledby="setup-title"]',
    title: "Your first steps",
    text: "What to do first, in order. Save your website in your profile and I'll fill it in for you.",
  },
  {
    id: "notes",
    target: '[aria-labelledby="loopy-notes"]',
    title: "Tips from me",
    text: "Small marketing tips you can use today. Tap the top card for the next one.",
  },
  {
    id: "pipeline",
    target: '[aria-labelledby="pipeline-title"]',
    title: "How the research works",
    text: "Four stages. You can watch them finish, or play a puzzle with me while you wait.",
  },
  {
    id: "outputs",
    target: '[aria-labelledby="outputs-title"]',
    title: "What you'll get",
    text: "Your competitors and their ads, what buyers ask Google, a diagnosis and your plan for the week.",
  },
];

/** Home once there are analyses on it. */
const WORKSPACE: TourStep[] = [
  {
    id: "counts",
    target: '[data-tour="counts"]',
    title: "Your numbers",
    text: "How many analyses you've run, how many plans are ready and how many questions you've asked.",
  },
  {
    id: "latest",
    target: '[aria-labelledby="latest-title"]',
    title: "Pick up where you left off",
    text: "Your newest analysis, and how far the research has got. Open it to see the plan.",
  },
  {
    id: "earlier",
    target: '[aria-labelledby="recent-title"]',
    title: "Your earlier analyses",
    text: "Every other business you've looked at. Open any of them again.",
  },
  {
    id: "business",
    target: '[aria-labelledby="business-title"]',
    title: "Your business",
    text: "Your company, website and role. Press Edit to change them.",
  },
  {
    id: "notes",
    target: '[aria-labelledby="loopy-notes"]',
    title: "Tips from me",
    text: "Small marketing tips picked for your latest analysis. Tap the top card for the next one.",
  },
  {
    id: "new",
    target: '[aria-labelledby="new-title"]',
    title: "Look at another website",
    text: "A competitor, a new product, or your own site again after you've changed it.",
  },
];

/** Loopy shows a new account around Home, and leaves them at the first thing to do. */
export function HomeTour({ firstName, firstRun }: { firstName: string; firstRun: boolean }) {
  const steps: TourStep[] = [
    {
      id: "hello",
      title: `Hi ${firstName}, I'm Loopy`,
      text: "I'll show you what everything on this page is for. It takes less than a minute.",
    },
    ...(firstRun ? FIRST_RUN : WORKSPACE),
    HISTORY,
    THEME,
    ACCOUNT,
    {
      id: "end",
      title: "That's everything here",
      text: firstRun
        ? "Run your first analysis. When the plan is ready, I'll show you around that too."
        : "Open an analysis next. The first time you do, I'll show you around the plan too.",
    },
  ];

  return (
    <Tour
      id="home"
      ready
      steps={steps}
      doneLabel={firstRun ? "Add my website" : "Done"}
      onDone={() => {
        if (firstRun) document.querySelector<HTMLInputElement>('[aria-labelledby="connect-title"] input')?.focus();
      }}
    />
  );
}
