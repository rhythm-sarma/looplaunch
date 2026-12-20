import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { RevealOnScroll } from "./RevealOnScroll";
import "./blog.css";

/** The frame around the blog index and every post: a plain top bar, the page, and the site footer. */
export function BlogShell({ children, onIndex = false }: { children: ReactNode; onIndex?: boolean }) {
  return (
    <div data-always-dark="" className="blog">
      <header className="blog-bar">
        <div className="blog-wrap blog-bar-in">
          <Link href="/" className="blog-logo-link">
            <Image src="/logo.png" alt="Loop Launch" width={120} height={40} className="blog-logo" priority />
          </Link>
          <nav aria-label="Main" className="blog-nav">
            <Link href="/blog" className="blog-navlink" aria-current={onIndex ? "page" : undefined}>
              Blog
            </Link>
            <Link href="/about" className="blog-navlink">
              About us
            </Link>
            <Link href="/" className="blog-btn">
              Join the waitlist
            </Link>
          </nav>
        </div>
      </header>
      <main className="blog-main">{children}</main>
      <LandingFooter />
      <RevealOnScroll />
    </div>
  );
}
