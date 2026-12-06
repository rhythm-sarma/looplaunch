import type { Metadata } from "next";
import Link from "next/link";
import { ProductShell } from "@/components/product/ProductShell";
import { AskLoopyPreview } from "@/components/product/ProductInteractive";
import { isWaitlistOn } from "@/lib/auth/team";
import { getSiteUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";

const siteUrl = getSiteUrl();

export const metadata: Metadata = {
  title: "How Loopy Works: Virtual CMO",
  description:
    "See how Loop Launch's virtual CMO Loopy crawls your website, inspects live Google competitors and ads, diagnoses your positioning gap, and writes a 7-day sprint.",
  alternates: { canonical: "/how-it-works" },
  keywords: [
    "how virtual CMO works",
    "Loop Launch how it works",
    "Loopy virtual CMO pipeline",
    "competitor Google Ads analysis",
    "7-day marketing sprint",
  ],
  openGraph: {
    title: "How Loopy Works: Virtual CMO | Loop Launch",
    description:
      "Website crawl, live Google competitor and ad research, buyer questions, positioning diagnosis, and a 7-day execution plan.",
    url: `${siteUrl}/how-it-works`,
  },
};

const HOW_STEPS = [
  {
    name: "Share your site and 9 context answers",
    text: "Enter your website URL, role, industry, stage, core offer, audience, sales channels, main headache, 30-day goal, and an optional pitch deck.",
  },
  {
    name: "Crawl your site and verify your business profile",
    text: "Loop Launch crawls your live pages to read your actual products, pricing signals, and messaging before running any market search.",
  },
  {
    name: "Gather live competitor, ad, and buyer search signals",
    text: "Loopy searches Google for up to 10 verified competitors, inspects active creatives in Google Ads Transparency Center, and pulls People Also Ask buyer questions and Trends timing.",
  },
  {
    name: "Receive your diagnosis, 7-day sprint, and CMO chat",
    text: "Get your Stop/Start decisions, a MON-SUN plan tailored to your channels, a KPI and kill signal, daily email reminders, and cited follow-up answers.",
  },
];

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebPage",
      "@id": `${siteUrl}/how-it-works#webpage`,
      "url": `${siteUrl}/how-it-works`,
      "name": "How Loopy Works: Virtual CMO | Loop Launch",
      "description": metadata.description,
      "isPartOf": { "@id": `${siteUrl}/#website` },
    },
    {
      "@type": "BreadcrumbList",
      "itemListElement": [
        { "@type": "ListItem", "position": 1, "name": "Home", "item": siteUrl },
        { "@type": "ListItem", "position": 2, "name": "How it works", "item": `${siteUrl}/how-it-works` },
      ],
    },
    {
      "@type": "HowTo",
      "name": "How to build a 7-day marketing plan with Loopy, Loop Launch's Virtual CMO",
      "description": metadata.description,
      "step": HOW_STEPS.map((s, idx) => ({
        "@type": "HowToStep",
        "position": idx + 1,
        "name": s.name,
        "text": s.text,
      })),
    },
  ],
};

export default function HowItWorksPage() {
  const waitlistOn = isWaitlistOn();

  return (
    <ProductShell currentPath="/how-it-works">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      {/* ─── Hero + Demo Video ─── */}
      <section className="lp-band lp-band--hero">
        <div className="lp-wrap lp-hero-grid">
          <div>
            <h1 className="lp-h1">
              How Loopy plans
              <br />
              your week.
            </h1>
            <p className="lp-lead mt-6">
              Loopy, the virtual CMO product by Loop Launch, never guesses from a blank prompt. It inspects your website,
              live Google search results, and competitor ads before writing a single recommendation.
            </p>
            <div className="lp-actions">
              <Link href="/#hero-section" className="lp-btn lp-btn--primary">
                {waitlistOn ? "Join the waitlist" : "Run your analysis"}
              </Link>
              <Link href="/virtual-cmo" className="lp-textlink">
                Meet Loopy, the product <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>

          <div className="lp-video">
            <video
              src="/demo/loop-launch-demo.mp4"
              poster="/demo/loop-launch-demo-poster.jpg"
              controls
              playsInline
              preload="metadata"
              aria-label="Walkthrough of Loopy by Loop Launch building a marketing analysis and 7-day plan"
            />
          </div>
        </div>
      </section>

      {/* ─── Four-Stage Architecture ─── */}
      <section className="lp-band lp-band--surface" aria-labelledby="pipeline-heading">
        <div className="lp-wrap">
          <h2 className="lp-h2" id="pipeline-heading">
            Four stages from URL to weekly sprint.
          </h2>
          <p className="lp-lead mt-4">
            Every recommendation traces back to evidence collected in that run, never fabricated metrics or borrowed
            templates.
          </p>

          <div className="lp-pipeline">
            {/* Stage 1 */}
            <article className="lp-stage">
              <div className="lp-stage__copy">
                <h3 className="lp-h3">1. Your website, 9 answers, and optional deck</h3>
                <p>
                  You start with your URL and nine concise questions covering who buys, where you sell, your stage,
                  your biggest headache, and your 30-day goal. Optionally attach a pitch deck PDF or presentation.
                </p>
                <p>
                  Loop Launch crawls your live pages to extract your real products, pricing disclosures, and positioning
                  claims so every downstream search reflects your actual business.
                </p>
              </div>
              <div className="lp-stage__media lp-ui" data-ui>
                <div className="lp-ui__head">
                  <b>Business profile extracted</b>
                  <span className="lp-pill lp-pill--green">Website crawled</span>
                </div>
                <ul className="lp-ui__list">
                  <li className="lp-ui__item">
                    <div className="lp-ui__row">
                      <strong className="text-[#f4f4f5]">Core offer</strong>
                      <span className="text-[#a1a1aa] text-xs">Confidence 0.94</span>
                    </div>
                    <p className="mt-1 text-[#a1a1aa]">Small-batch coffee roasted to order, shipped in 3 plans.</p>
                  </li>
                  <li className="lp-ui__item">
                    <div className="lp-ui__row">
                      <strong className="text-[#f4f4f5]">Buyer search terms derived</strong>
                      <span className="text-[#a1a1aa] text-xs">5 queries</span>
                    </div>
                    <p className="mt-1 text-[#a1a1aa]">fresh coffee subscription, best whole bean delivery, roast date coffee</p>
                  </li>
                </ul>
              </div>
            </article>

            {/* Stage 2 */}
            <article className="lp-stage lp-stage--flip">
              <div className="lp-stage__copy">
                <h3 className="lp-h3">2. Live competitor discovery &amp; ad inspection</h3>
                <p>
                  Instead of listing famous brands from memory, Loopy searches Google in your target market (country
                  or city) to find up to 10 verified direct, indirect, and marketplace competitors, each scored from 0 to
                  100 with supporting citations.
                </p>
                <p>
                  It then checks search ads and Google&apos;s Ads Transparency Center so you can see how rivals position
                  against you and whether anyone is bidding on your brand name.
                </p>
              </div>
              <div className="lp-stage__media lp-ui" data-ui>
                <div className="lp-ui__head">
                  <b>Search Intel · Verified rivals &amp; ads</b>
                  <span className="lp-pill lp-pill--yellow">Google Ads Transparency</span>
                </div>
                <ul className="lp-ui__list">
                  <li className="lp-ui__item">
                    <div className="lp-ui__row">
                      <strong className="text-[#f4f4f5]">Parcel Beans</strong>
                      <span className="lp-pill lp-pill--green">Match 86/100</span>
                    </div>
                    <p className="mt-1 text-[#a1a1aa]">3 active search ads: &ldquo;Fresh coffee for half the price...&rdquo;</p>
                  </li>
                  <li className="lp-ui__item">
                    <div className="lp-ui__row">
                      <strong className="text-[#f4f4f5]">Driftwood Roasters</strong>
                      <span className="lp-pill lp-pill--muted">Match 74/100</span>
                    </div>
                    <p className="mt-1 text-[#a1a1aa]">Ranks organically on category comparison searches.</p>
                  </li>
                </ul>
              </div>
            </article>

            {/* Stage 3 */}
            <article className="lp-stage">
              <div className="lp-stage__copy">
                <h3 className="lp-h3">3. Buyer questions &amp; category timing signals</h3>
                <p>
                  Loopy gathers real &ldquo;People Also Ask&rdquo; questions buyers search on Google alongside category
                  content signals: 12-month and 7-day Google Trends peaks, best posting hours in your time zone,
                  reference YouTube shorts, and current news hooks.
                </p>
                <p>
                  That ensures your content and messaging answer what customers actually hesitate over before buying.
                </p>
              </div>
              <div className="lp-stage__media lp-ui" data-ui>
                <div className="lp-ui__head">
                  <b>Content &amp; demand signals</b>
                  <span className="lp-pill lp-pill--purple">Trends + Buyer Qs</span>
                </div>
                <ul className="lp-ui__list">
                  <li className="lp-ui__item">
                    <strong className="text-[#f4f4f5]">Peak window</strong>
                    <p className="mt-1 text-[#a1a1aa]">Tue &amp; Thu evenings · Search interest rising over last 90 days</p>
                  </li>
                  <li className="lp-ui__item">
                    <strong className="text-[#f4f4f5]">Top buyer question</strong>
                    <p className="mt-1 text-[#a1a1aa]">&ldquo;How long does whole-bean coffee stay fresh after roasting?&rdquo;</p>
                  </li>
                </ul>
              </div>
            </article>

            {/* Stage 4 */}
            <article className="lp-stage lp-stage--flip">
              <div className="lp-stage__copy">
                <h3 className="lp-h3">4. Positioning diagnosis &amp; 7-day execution sprint</h3>
                <p>
                  Finally, Loopy produces a grounded strategic diagnosis (SWOT, current vs. ideal positioning, and gap)
                  and builds your prioritized 7-day sprint: MON-SUN tasks, clear Stop / Start calls, one metric to track,
                  and a concrete kill signal so you know when to pivot.
                </p>
                <p>
                  Turn on daily plan emails to receive one step each morning, export a PDF or mind map, or expand into a
                  14-day growth roadmap.
                </p>
              </div>
              <div className="lp-stage__media lp-ui" data-ui>
                <div className="lp-ui__head">
                  <b>7-day execution sprint</b>
                  <span className="lp-pill lp-pill--green">MON-SUN</span>
                </div>
                <ul className="lp-ui__list">
                  <li className="lp-ui__item">
                    <strong className="text-[#f4f4f5]">STOP</strong>
                    <p className="mt-1 text-[#a1a1aa]">Generic lifestyle captions with no roast date or pricing context.</p>
                  </li>
                  <li className="lp-ui__item">
                    <strong className="text-[#f4f4f5]">START</strong>
                    <p className="mt-1 text-[#a1a1aa]">MON: Add roast-date badge above the fold · WED: Film packing proof clip.</p>
                  </li>
                  <li className="lp-ui__item">
                    <strong className="text-[#f4f4f5]">Kill signal</strong>
                    <p className="mt-1 text-[#a1a1aa]">If product-page conversion stays under 1.5% after 7 days, revise offer trial.</p>
                  </li>
                </ul>
              </div>
            </article>
          </div>
        </div>
      </section>

      {/* ─── Interactive Follow-up Demo ─── */}
      <section className="lp-band" aria-labelledby="followup-heading">
        <div className="lp-wrap lp-split">
          <div>
            <h2 className="lp-h2" id="followup-heading">
              Follow up like you&apos;re talking to a CMO.
            </h2>
            <p className="lp-body mt-4">
              A plan is only useful when you can interrogate it. Ask Loopy follow-up questions to compare competitors,
              script short-form Reels or Shorts, test a pricing pivot, or pull fresh web sources when needed.
            </p>
            <div className="mt-6 flex flex-wrap gap-6">
              <Link href="/who-it-serves" className="lp-textlink">
                See who Loop Launch serves <span aria-hidden="true">→</span>
              </Link>
              <Link href="/virtual-cmo" className="lp-textlink">
                About Loopy, the Virtual CMO <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>

          <AskLoopyPreview />
        </div>
      </section>
    </ProductShell>
  );
}
