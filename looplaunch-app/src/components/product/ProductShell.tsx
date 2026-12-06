import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { INSTAGRAM_URL } from "@/components/brand/Instagram";
import { isWaitlistOn } from "@/lib/auth/team";
import { siteConfig } from "@/lib/seo";
import { ProductMotionObserver } from "./ProductInteractive";
import "./product.css";

export type ProductNavSlug = "/virtual-cmo" | "/how-it-works" | "/who-it-serves";

const PRODUCT_NAV: { label: string; href: ProductNavSlug }[] = [
  { label: "Virtual CMO", href: "/virtual-cmo" },
  { label: "How it works", href: "/how-it-works" },
  { label: "Who it serves", href: "/who-it-serves" },
];

interface ProductShellProps {
  currentPath: ProductNavSlug;
  children: ReactNode;
}

/** Shared server-rendered shell for the public Virtual CMO product pages. */
export function ProductShell({ currentPath, children }: ProductShellProps) {
  const waitlistOn = isWaitlistOn();
  const ctaLabel = waitlistOn ? "Join waitlist" : "Start analysis";
  const ctaHref = "/#hero-section";
  const email = siteConfig.links.contact;

  return (
    <div className="lp font-sans">
      <ProductMotionObserver />
      <header className="lp-header">
        <div className="lp-wrap lp-header__bar">
          <Link href="/" className="lp-header__brand" aria-label="Loop Launch home">
            <Image src="/logo.png" alt="Loop Launch" width={145} height={48} className="h-8 w-auto object-contain sm:h-9" priority />
          </Link>

          <nav className="lp-header__nav" aria-label="Product pages">
            {PRODUCT_NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={currentPath === item.href ? "page" : undefined}
                className="lp-navlink"
              >
                {item.label}
              </Link>
            ))}
            <Link href={ctaHref} className="lp-btn lp-btn--primary lp-btn--sm">
              {ctaLabel}
            </Link>
          </nav>
        </div>

        <nav className="lp-wrap lp-header__subnav" aria-label="Product pages mobile">
          {PRODUCT_NAV.map((item) => (
            <Link key={item.href} href={item.href} aria-current={currentPath === item.href ? "page" : undefined}>
              {item.label}
            </Link>
          ))}
        </nav>
      </header>

      <main className="flex-1">{children}</main>

      <section className="lp-band" aria-label="Get started with Loopy">
        <div className="lp-wrap">
          <div className="lp-close-box">
            <Image
              src="/loopy-cutout.webp"
              alt="Loopy, the virtual CMO built by Loop Launch"
              width={283}
              height={360}
              className="h-24 w-auto object-contain"
            />
            <div>
              <h2 className="lp-h2">Ready to put Loopy to work?</h2>
              <p className="lp-body mt-3">
                Loop Launch started as a marketing service for 43+ founders. Loopy is our virtual CMO product, built to
                scan your business, study your competitors, and give you a clear 7-day plan.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link href={ctaHref} className="lp-btn lp-btn--primary">
                {waitlistOn ? "Join the waitlist" : "Get your 7-day plan"}
              </Link>
            </div>
          </div>
        </div>
      </section>

      <footer className="lp-footer">
        <div className="lp-wrap">
          <div className="lp-footer__top">
            <div>
              <Link href="/" className="inline-block">
                <Image src="/logo.png" alt="Loop Launch" width={97} height={32} className="h-8 w-auto object-contain" />
              </Link>
              <p className="mt-3 text-[#a1a1aa]">
                Loop Launch started as a marketing service. Loopy is our virtual CMO product.
              </p>
            </div>

            <nav className="lp-footer__links" aria-label="Footer">
              <Link href="/">Home</Link>
              <Link href="/virtual-cmo">Virtual CMO</Link>
              <Link href="/how-it-works">How it works</Link>
              <Link href="/who-it-serves">Who it serves</Link>
              <a href={`mailto:${email}`}>Contact</a>
              <Link href="/privacy">Privacy</Link>
              <Link href="/terms">Terms</Link>
            </nav>
          </div>

          <div className="lp-footer__bottom">
            <p>© {new Date().getFullYear()} Loop Launch.</p>
            <p>
              <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer">
                Instagram @looplaunch.in
              </a>{" "}
              <span aria-hidden="true">·</span> <a href={`mailto:${email}`}>{email}</a>
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
