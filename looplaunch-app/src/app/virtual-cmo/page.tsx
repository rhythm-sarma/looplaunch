import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ProductShell } from "@/components/product/ProductShell";
import { AskLoopyPreview } from "@/components/product/ProductInteractive";
import { isWaitlistOn } from "@/lib/auth/team";
import { getSiteUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";

const siteUrl = getSiteUrl();

export const metadata: Metadata = {
  title: "Virtual CMO: Meet Loopy",
  description:
    "Loop Launch began as a hands-on marketing service for founders. Loopy is our virtual CMO product, built to scan your business, rivals and market, then plan your week.",
  alternates: { canonical: "/virtual-cmo" },
  keywords: [
    "virtual CMO",
    "Loopy virtual CMO",
    "Loop Launch virtual CMO",
    "virtual chief marketing officer",
    "AI virtual CMO for founders",
    "startup virtual CMO",
  ],
  openGraph: {
    title: "Virtual CMO: Meet Loopy | Loop Launch",
    description:
      "Loop Launch began as a marketing service. Loopy is its virtual CMO product for founders who need clear weekly direction.",
    url: `${siteUrl}/virtual-cmo`,
  },
};

const FAQS = [
  {
    q: "What is a virtual CMO?",
    a: "A virtual CMO acts as the strategic marketing lead for a business that doesn't have a full-time Chief Marketing Officer yet. Instead of leaving founders to guess what to post or where to spend, a virtual CMO audits your business, studies competitors, reads buyer demand, and sets clear weekly priorities.",
  },
  {
    q: "How are Loop Launch and Loopy related?",
    a: "Loop Launch is the company: we began as a hands-on marketing service running organic-first and community-first growth for 43+ founders across 23+ industries. Loopy is our virtual CMO software product, built from 1,550+ hours of that work so founders can access the same strategic thinking without an agency retainer.",
  },
  {
    q: "How is Loopy different from ChatGPT or a generic AI writer?",
    a: "Generic AI tools start from a blank prompt and invent broad marketing ideas. Loopy crawls your actual website, inspects live Google search results, checks Google Ads Transparency Center creatives, reads buyer questions, and pairs that evidence with Loop Launch's own marketing frameworks.",
  },
  {
    q: "Does Loopy replace my marketing team or execute campaigns for me?",
    a: "No. Loopy replaces the missing strategy layer: telling you or your team what to stop, what to start, what angle to own, and what to ship over the next 7 days. You and your team keep execution fast and authentic.",
  },
  {
    q: "Can I ask follow-up questions after my plan is generated?",
    a: "Yes. Every analysis opens an ongoing advisory conversation with Loopy where you can test pivots, request short-form video scripts, compare specific rivals, and export a 14-day roadmap or mind map.",
  },
];

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebPage",
      "@id": `${siteUrl}/virtual-cmo#webpage`,
      "url": `${siteUrl}/virtual-cmo`,
      "name": "Virtual CMO: Meet Loopy | Loop Launch",
      "description": metadata.description,
      "isPartOf": { "@id": `${siteUrl}/#website` },
      "about": { "@id": `${siteUrl}/#software` },
    },
    {
      "@type": "BreadcrumbList",
      "itemListElement": [
        { "@type": "ListItem", "position": 1, "name": "Home", "item": siteUrl },
        { "@type": "ListItem", "position": 2, "name": "Virtual CMO", "item": `${siteUrl}/virtual-cmo` },
      ],
    },
    {
      "@type": "FAQPage",
      "mainEntity": FAQS.map((item) => ({
        "@type": "Question",
        "name": item.q,
        "acceptedAnswer": { "@type": "Answer", "text": item.a },
      })),
    },
  ],
};

export default function VirtualCmoPage() {
  const waitlistOn = isWaitlistOn();

  return (
    <ProductShell currentPath="/virtual-cmo">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      {/* ─── Hero ─── */}
      <section className="lp-band lp-band--hero">
        <div className="lp-wrap lp-hero-grid">
          <div>
            <h1 className="lp-h1">
              Loopy, your
              <br />
              Virtual CMO.
            </h1>
            <p className="lp-lead mt-6">
              Loop Launch began as a marketing service. <strong className="lp-strong">Loopy</strong> is our virtual CMO
              product, built to scan your business, study live rivals, and hand you a clear weekly plan.
            </p>
            <div className="lp-actions">
              <Link href="/#hero-section" className="lp-btn lp-btn--primary">
                {waitlistOn ? "Join the waitlist" : "Start your analysis"}
              </Link>
              <Link href="/how-it-works" className="lp-textlink">
                See how it works <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>

          <div className="lp-ui" data-ui>
            <div className="lp-ui__head">
              <b>Virtual CMO brief · Sample output</b>
              <span className="lp-pill lp-pill--green">Live search</span>
            </div>
            <ul className="lp-ui__list">
              <li className="lp-ui__item">
                <div className="lp-ui__row">
                  <strong className="text-[#f4f4f5]">What Loop Launch is</strong>
                  <span className="lp-pill lp-pill--muted">Company</span>
                </div>
                <p className="mt-1.5 text-[#a1a1aa]">
                  Started as a hands-on marketing service for 43+ founders across 23+ industries.
                </p>
              </li>
              <li className="lp-ui__item">
                <div className="lp-ui__row">
                  <strong className="text-[#f4f4f5]">What Loopy is</strong>
                  <span className="lp-pill lp-pill--purple">Product</span>
                </div>
                <p className="mt-1.5 text-[#a1a1aa]">
                  Our virtual CMO software: reads your website, rivals and buyer demand, then plans your week.
                </p>
              </li>
              <li className="lp-ui__item">
                <div className="lp-ui__row">
                  <strong className="text-[#f4f4f5]">What you ship</strong>
                  <span className="lp-pill lp-pill--yellow">7-day sprint</span>
                </div>
                <p className="mt-1.5 text-[#a1a1aa]">
                  Stop/start priorities, positioning angle, MON-SUN actions, and cited follow-up answers.
                </p>
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* ─── Company vs. Product Origin Story ─── */}
      <section className="lp-band lp-band--surface" aria-labelledby="origin-heading">
        <div className="lp-wrap">
          <div className="lp-split">
            <div>
              <h2 className="lp-h2" id="origin-heading">
                Built from a real marketing service.
              </h2>
            </div>
            <div className="space-y-4">
              <p className="lp-body">
                Most AI marketing tools are built by prompt engineers guessing what founders need. Loop Launch started
                the other way around: for roughly 1.8 years, our team worked directly with founders as a hands-on
                marketing service, building organic-first and community-first traction across consumer brands, SaaS, and
                education.
              </p>
              <p className="lp-body">
                Again and again, we saw the same bottleneck: founders didn&apos;t lack effort. They lacked someone senior
                to look at their product, study their competitors, and decide what was actually worth doing this week.
                So 11 of us put 1,550+ hours of real client work into <strong className="lp-strong">Loopy</strong>, our
                virtual CMO product.
              </p>
            </div>
          </div>

          <dl className="lp-stats">
            <div className="lp-stat">
              <dt>1.8 yrs</dt>
              <dd>Running hands-on marketing for founders before productizing into Loopy</dd>
            </div>
            <div className="lp-stat">
              <dt>43+</dt>
              <dd>Founders worked with across India, UAE, Singapore, US, UK, and Europe</dd>
            </div>
            <div className="lp-stat">
              <dt>23+</dt>
              <dd>Industries tested across organic content, search, and positioning</dd>
            </div>
            <div className="lp-stat">
              <dt>1,550+ hrs</dt>
              <dd>Of human marketing judgment distilled into Loop Launch&apos;s virtual CMO system</dd>
            </div>
          </dl>

          <div className="lp-gallery">
            <figure className="lp-shot">
              <Image
                src="/by-hand/02.webp"
                alt="Why Loop Launch started as a marketing team focused on how marketing should actually be done"
                width={960}
                height={1280}
                sizes="(min-width: 760px) 31vw, 100vw"
              />
              <figcaption>Started as a hands-on team solving how growth should actually be done for founders.</figcaption>
            </figure>
            <figure className="lp-shot">
              <Image
                src="/by-hand/05.webp"
                alt="Loop Launch organic-first marketing approach that grew leads 2.3x to 2.5x before running ads"
                width={960}
                height={1280}
                sizes="(min-width: 760px) 31vw, 100vw"
              />
              <figcaption>Organic proof first, paid spend only on winning angles, leading to 2.3x to 2.5x lead lift.</figcaption>
            </figure>
            <figure className="lp-shot">
              <Image
                src="/by-hand/09.webp"
                alt="Loop Launch turning its agency learnings into Loopy, the virtual CMO product"
                width={960}
                height={1280}
                sizes="(min-width: 760px) 31vw, 100vw"
              />
              <figcaption>Everything learned in service delivery, productized into Loopy, your virtual CMO.</figcaption>
            </figure>
          </div>
        </div>
      </section>

      {/* ─── What Loopy Delivers ─── */}
      <section className="lp-band" aria-labelledby="deliverables-heading">
        <div className="lp-wrap">
          <h2 className="lp-h2" id="deliverables-heading">
            What our Virtual CMO gives you.
          </h2>
          <p className="lp-lead mt-4">
            Every run combines live market observations with structured strategic judgment, never generic templates.
          </p>

          <div className="lp-rows lp-rows--2col">
            <article className="lp-panel">
              <h3 className="lp-h3">Business &amp; positioning diagnosis</h3>
              <p>
                Loopy crawls your live website and reads your optional pitch deck to extract what you actually sell, how
                clear your offer is, and the positioning gap you can own against rivals.
              </p>
            </article>
            <article className="lp-panel">
              <h3 className="lp-h3">Verified rivals &amp; Google Ads radar</h3>
              <p>
                Surfaces up to 10 direct and indirect competitors from real Google search results, scores similarity
                from 0 to 100, and pulls active creatives from Google&apos;s Ads Transparency Center.
              </p>
            </article>
            <article className="lp-panel">
              <h3 className="lp-h3">Buyer search &amp; content signals</h3>
              <p>
                Collects real &ldquo;People Also Ask&rdquo; buyer questions, Google Trends seasonality and best posting
                hours, YouTube reference videos, and category news hooks tailored to your market.
              </p>
            </article>
            <article className="lp-panel">
              <h3 className="lp-h3">7-day sprint &amp; ongoing advisory</h3>
              <p>
                Turns the research into Stop / Start decisions, a MON-SUN action plan, a single KPI and kill signal,
                daily email steps, and an interactive chat with Loopy grounded in cited sources.
              </p>
            </article>
          </div>
        </div>
      </section>

      {/* ─── Interactive Ask Loopy Sample ─── */}
      <section className="lp-band lp-band--surface" aria-labelledby="ask-preview-heading">
        <div className="lp-wrap lp-split">
          <div>
            <h2 className="lp-h2" id="ask-preview-heading">
              Ask Loopy what you&apos;d ask a CMO.
            </h2>
            <p className="lp-body mt-4">
              Once your analysis finishes, Loopy stays on as an advisor for that business. Test positioning shifts,
              request ready-to-film short video scripts, or drill into competitor ad copy.
            </p>
            <p className="mt-6">
              <Link href="/who-it-serves" className="lp-textlink">
                See which founders &amp; industries Loopy serves <span aria-hidden="true">→</span>
              </Link>
            </p>
          </div>
          <AskLoopyPreview />
        </div>
      </section>

      {/* ─── Comparison Table ─── */}
      <section className="lp-band" aria-labelledby="compare-heading">
        <div className="lp-wrap">
          <h2 className="lp-h2" id="compare-heading">
            How Loopy compares to alternatives.
          </h2>
          <p className="lp-lead mt-4">
            Built to bridge the gap between generic AI prompts and expensive retainers.
          </p>

          <div className="lp-table-wrap">
            <table className="lp-table">
              <caption className="sr-only">Comparison of Generic AI Chat, Marketing Agencies, and Loopy by Loop Launch</caption>
              <thead>
                <tr>
                  <th scope="col">Dimension</th>
                  <th scope="col">Generic AI chat</th>
                  <th scope="col">Marketing agency</th>
                  <th scope="col" className="lp-col-ours">Loopy (Virtual CMO)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Starting evidence</th>
                  <td data-label="Generic AI chat">Whatever you paste into a prompt; often invents competitors or trends.</td>
                  <td data-label="Marketing agency">Manual kickoff calls and decks, usually taking 2 to 4 weeks.</td>
                  <td data-label="Loopy (Virtual CMO)" className="lp-col-ours">Crawls your site + pulls live Google results, competitor ads, and buyer questions.</td>
                </tr>
                <tr>
                  <th scope="row">Strategic thinking</th>
                  <td data-label="Generic AI chat">Broad textbook checklists that sound identical across brands.</td>
                  <td data-label="Marketing agency">Strong when senior strategists stay on the account; costly otherwise.</td>
                  <td data-label="Loopy (Virtual CMO)" className="lp-col-ours">Encoded from 1,550+ hours of Loop Launch&apos;s real marketing service work.</td>
                </tr>
                <tr>
                  <th scope="row">Weekly output</th>
                  <td data-label="Generic AI chat">Long brainstorm lists with no prioritization or kill criteria.</td>
                  <td data-label="Marketing agency">Monthly slide decks and retainer execution deliverables.</td>
                  <td data-label="Loopy (Virtual CMO)" className="lp-col-ours">Clear Stop / Start choices, MON-SUN execution sprint, KPI, and kill signal.</td>
                </tr>
                <tr>
                  <th scope="row">Speed &amp; access</th>
                  <td data-label="Generic AI chat">Instant, but ungrounded and forgetful across sessions.</td>
                  <td data-label="Marketing agency">High monthly retainer and scheduled meetings.</td>
                  <td data-label="Loopy (Virtual CMO)" className="lp-col-ours">Minutes per analysis, saved workspace, PDF/mind map export, and daily plan emails.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* ─── FAQ ─── */}
      <section className="lp-band lp-band--surface" aria-labelledby="vcmo-faq-heading">
        <div className="lp-wrap">
          <h2 className="lp-h2" id="vcmo-faq-heading">
            Questions about our Virtual CMO.
          </h2>
          <div className="lp-faq">
            {FAQS.map((item) => (
              <details key={item.q} name="vcmo-faq">
                <summary>{item.q}</summary>
                <div className="lp-faq__ans">
                  <p>{item.a}</p>
                </div>
              </details>
            ))}
          </div>
        </div>
      </section>
    </ProductShell>
  );
}
