import type { Metadata } from "next";
import { LegalPage, LegalSection } from "@/components/legal/LegalPage";
import { siteConfig } from "@/lib/seo";

export const metadata: Metadata = {
  title: "About us",
  description:
    "Loop Launch started as a marketing agency. Everything we learned working with 43+ founders is now becoming a virtual CMO.",
  alternates: { canonical: "/about" },
};

const contact = siteConfig.links.contact;

/** The facts here come from the founder's story on the landing page (the @looplaunch.in slides). */
export default function AboutPage() {
  return (
    <LegalPage
      title="About us"
      intro={
        <p>
          Loop Launch started as a marketing agency. We saw a gap between how people think marketing works and how it
          should actually be done, so one crazy head found a team of crazy heads and got to work. We never did &ldquo;this
          is how it&apos;s done&rdquo;. We stayed raw and chill, and that&apos;s exactly what our founders loved.
        </p>
      }
    >
      <LegalSection title="How we did it">
        <p>
          We built a community for every brand and brought in loyal customers, not just followers. We went all in on
          organic reach first, and only the posts that won organically got ads.
        </p>
        <ul>
          <li>
            <strong>5 million+ organic views</strong> in our first 60 days.
          </li>
          <li>
            <strong>Leads up 2.3x to 2.5x</strong> for the brands we worked with.
          </li>
          <li>
            <strong>43+ founders</strong> across <strong>23+ industries</strong>: food &amp; beverage, clothing,
            e&#8209;commerce, education, travel, tech and SaaS, and one semiconductor simulator class on YouTube.
          </li>
          <li>
            <strong>Clients across</strong> India, UAE, Singapore, Vietnam, Australia, the US, the UK and Europe.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="The team">
        <p>
          We&apos;re fully remote. In the early days people came and went, then the right ones stayed, and that core team
          held everything up. Our founder won the Youth Icon Award in 2026.
        </p>
      </LegalSection>

      <LegalSection title="What's next">
        <p>
          Everything we learned is now becoming a product: Loop Launch, your virtual CMO. It studies your business, your
          competitors and your market, and tells you what to stop, what to start and what to do this week. The kind of
          thinking a CMO brings, for founders who can&apos;t afford one yet.
        </p>
        <p>
          Say hello at <a href={`mailto:${contact}`}>{contact}</a> or on Instagram at{" "}
          <a href="https://www.instagram.com/looplaunch.in/" target="_blank" rel="noopener noreferrer">
            @looplaunch.in
          </a>
          .
        </p>
      </LegalSection>
    </LegalPage>
  );
}
