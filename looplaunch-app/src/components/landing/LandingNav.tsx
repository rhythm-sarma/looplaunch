"use client";

import Image from "next/image";
import Link from "next/link";
import { INSTAGRAM_URL, InstagramIcon } from "@/components/brand/Instagram";
import { LogoMenu } from "@/components/brand/LogoMenu";
import { smoothScrollTo } from "@/lib/smooth-scroll";

export interface NavLinkItem {
  label: string;
  href: string;
}

interface LandingNavProps {
  onGetStarted?: () => void;
  /** Text of the purple button, e.g. "Join waitlist" while the site is invite-only. */
  ctaLabel?: string;
  /** Nav links; product pages and section anchors. */
  links?: NavLinkItem[];
  /**
   * The waitlist page sets this to false: no "Log in" link (the team logs in from the
   * footer) and a plain logo, since the logo menu offers to start an analysis.
   */
  appLinks?: boolean;
}

const LINKS: NavLinkItem[] = [
  { label: "Virtual CMO", href: "/virtual-cmo" },
  { label: "How it works", href: "/how-it-works" },
  { label: "Who it serves", href: "/who-it-serves" },
];

export function LandingNav({ onGetStarted, ctaLabel = "Get started", links = LINKS, appLinks = true }: LandingNavProps) {
  const jump = (e: React.MouseEvent, id: string) => {
    const target = document.getElementById(id);
    if (!target) return;
    e.preventDefault();
    smoothScrollTo(target);
  };

  const logo = (
    <Image src="/logo.png" alt="Loop Launch" width={145} height={48} className="h-8 w-auto object-contain sm:h-9" priority />
  );

  return (
    <header className="ll-nav">
      <div className="ll-wrap ll-nav__bar">
        {appLinks ? <LogoMenu>{logo}</LogoMenu> : <Link href="/">{logo}</Link>}

        <nav className="ll-nav__links ll-small" aria-label="Main">
          {links.map((link) =>
            link.href.startsWith("#") ? (
              <a key={link.href} href={link.href} onClick={(e) => jump(e, link.href.slice(1))} className="ll-link">
                {link.label}
              </a>
            ) : (
              <Link key={link.href} href={link.href} className="ll-link">
                {link.label}
              </Link>
            )
          )}
          {appLinks && (
            <Link href="/login" className="ll-link ll-nav__login">
              Log in
            </Link>
          )}
          <a
            href={INSTAGRAM_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Loop Launch on Instagram"
            className="ll-nav__ig"
          >
            <InstagramIcon />
          </a>
          <button type="button" onClick={onGetStarted} className="ll-button">
            {ctaLabel}
          </button>
        </nav>
      </div>

      <nav className="ll-wrap ll-nav__subnav ll-small" aria-label="Mobile sections">
        {links.map((link) =>
          link.href.startsWith("#") ? (
            <a key={link.href} href={link.href} onClick={(e) => jump(e, link.href.slice(1))} className="ll-link">
              {link.label}
            </a>
          ) : (
            <Link key={link.href} href={link.href} className="ll-link">
              {link.label}
            </Link>
          )
        )}
      </nav>
    </header>
  );
}
