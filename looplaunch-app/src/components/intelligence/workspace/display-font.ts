import { Gabarito } from "next/font/google";

// The Strategy tab's headings: rounder and heavier than Figtree, so headings and reading text look different.
// Gabarito has no ₹, so anything it's missing comes from Figtree (and not from a stand-in Arial).
const gabarito = Gabarito({ subsets: ["latin", "latin-ext"], display: "swap", variable: "--font-display", adjustFontFallback: false });
export const display = `${gabarito.variable} [font-family:var(--font-display),var(--font-brand),sans-serif] tracking-[-0.01em]`;
export const sectionTitle = `${display} text-[18px] @2xl:text-[20px] leading-[1.25] font-semibold text-ink text-balance`;
