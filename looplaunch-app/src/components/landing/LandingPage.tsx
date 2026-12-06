"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useOnboarding } from "@/lib/onboarding/context";
import { LandingNav, type NavLinkItem } from "./LandingNav";
import { HeroSection } from "./HeroSection";
import { StepsSection } from "./StepsSection";
import { AskSection } from "./AskSection";
import { SwitchesSection } from "./SwitchesSection";
import { StartClosingLine } from "./ClosingLine";
import { LandingClose } from "./LandingClose";
import { StickyJoin, WaitlistFooter, WaitlistSections } from "./WaitlistSections";
import { WaitlistHero } from "@/components/waitlist/WaitlistHero";
import { GameArena } from "@/components/waitlist/GameArena";
import { WaitlistGameProvider, useWaitlistGame } from "@/components/waitlist/WaitlistGame";
import { SmoothScroll } from "./SmoothScroll";
import "./landing.css";

const scrollToHero = () => {
  document.getElementById("hero-section")?.scrollIntoView({ behavior: "smooth" });
};

/** The full landing page with the onboarding questions in the hero (team only, at /home). */
export function LandingPage() {
  const { goToStep } = useOnboarding();

  const handleStartOnboarding = () => {
    goToStep(0);
    scrollToHero();
  };

  return (
    <LandingLayout
      hero={<HeroSection />}
      onNavCta={scrollToHero}
      sections={
        <>
          <StepsSection />
          <AskSection />
          <SwitchesSection />
          <StartClosingLine onStart={handleStartOnboarding} />
        </>
      }
      footer={<LandingClose />}
    />
  );
}

const WAITLIST_NAV: NavLinkItem[] = [
  { label: "Virtual CMO", href: "/virtual-cmo" },
  { label: "How it works", href: "/how-it-works" },
  { label: "Who it serves", href: "/who-it-serves" },
  { label: "FAQ", href: "#faq" },
];

/**
 * The public landing page while Loop Launch is invite-only: the waitlist hero, then the waitlist
 * sections (why, how, demo, what you get, proof, FAQ). Every join button opens
 * Loopy's snake over the page (with a skip), which ends in the join form.
 */
export function WaitlistLandingPage({ signedInEmail }: { signedInEmail?: string | null }) {
  return (
    <WaitlistGameProvider signedInEmail={signedInEmail}>
      <WaitlistLanding />
    </WaitlistGameProvider>
  );
}

function WaitlistLanding() {
  const { arena, openGame } = useWaitlistGame();

  return (
    <LandingLayout
      hero={<WaitlistHero />}
      navCtaLabel="Join waitlist"
      navLinks={WAITLIST_NAV}
      onNavCta={() => openGame()}
      waitlist
      sections={<WaitlistSections />}
      footer={
        <>
          <WaitlistFooter />
          <StickyJoin />
        </>
      }
      overlay={<GameArena />}
      inert={arena.open}
    />
  );
}

interface LandingLayoutProps {
  hero: ReactNode;
  onNavCta: () => void;
  /** Everything between the hero and the footer */
  sections: ReactNode;
  footer: ReactNode;
  navCtaLabel?: string;
  /** Nav links, when the page's navigation differs from the default ones. */
  navLinks?: NavLinkItem[];
  /** Invite-only page: login moves from the nav to the footer. */
  waitlist?: boolean;
  /** Drawn over the page (the snake game); `inert` takes the page out of reach while it's open. */
  overlay?: ReactNode;
  inert?: boolean;
}

function LandingLayout({ hero, onNavCta, sections, footer, navCtaLabel, navLinks, waitlist = false, overlay, inert = false }: LandingLayoutProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  useRevealOnScroll(rootRef);

  return (
    <div
      ref={rootRef}
      className={`ll font-sans min-h-svh flex flex-col selection:bg-white/10 selection:text-white`}
    >
      {/* The slow, smooth wheel scroll asked for on the landing page */}
      <SmoothScroll />

      <div className="contents" inert={inert}>
        <LandingNav onGetStarted={onNavCta} ctaLabel={navCtaLabel} links={navLinks} appLinks={!waitlist} />
        <main>
          {hero}
          {sections}
        </main>
        {footer}
      </div>

      {overlay}

    </div>
  );
}

/** Marks each [data-reveal] element with data-in as soon as it enters or passes the viewport. */
function useRevealOnScroll(rootRef: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    // A masked line sits below its clipping parent until it rises, so its parent is what's watched.
    const owner = new Map<Element, Element>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          (owner.get(entry.target) ?? entry.target).setAttribute("data-in", "");
          io.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -2% 0px", threshold: 0.01 }
    );
    const revealVisible = () => {
      const limit = window.innerHeight * 0.98;
      root.querySelectorAll("[data-reveal]:not([data-in])").forEach((el) => {
        const target = el.getAttribute("data-reveal") === "line" && el.parentElement ? el.parentElement : el;
        if (target.getBoundingClientRect().top <= limit) {
          el.setAttribute("data-in", "");
          io.unobserve(target);
        }
      });
    };
    const watch = () => {
      root.querySelectorAll("[data-reveal]:not([data-in])").forEach((el) => {
        const target = el.getAttribute("data-reveal") === "line" && el.parentElement ? el.parentElement : el;
        owner.set(target, el);
        io.observe(target);
      });
      revealVisible();
    };
    watch();
    // Parts that mount later (the closing line after joining) are picked up too, and fast jumps never miss reveals.
    const added = new MutationObserver(watch);
    added.observe(root, { childList: true, subtree: true });
    window.addEventListener("scroll", revealVisible, { passive: true });
    window.addEventListener("resize", revealVisible);
    return () => {
      io.disconnect();
      added.disconnect();
      window.removeEventListener("scroll", revealVisible);
      window.removeEventListener("resize", revealVisible);
    };
  }, [rootRef]);
}
