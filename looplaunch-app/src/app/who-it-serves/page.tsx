import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ProductShell } from "@/components/product/ProductShell";
import { IndustryPlaybookExplorer } from "@/components/product/ProductInteractive";
import { isWaitlistOn } from "@/lib/auth/team";
import { getSiteUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";

const siteUrl = getSiteUrl();

export const metadata: Metadata = {
  title: "Who It Serves: Virtual CMO for Founders",
  description:
    "Loopy by Loop Launch is built for founders, solo marketers, and lean teams across consumer brands, SaaS, education, and local businesses who need clear weekly marketing direction.",
  alternates: { canonical: "/who-it-serves" },
  keywords: [
    "virtual CMO for founders",
    "virtual CMO for startups",
    "virtual CMO for small business",
    "virtual CMO for D2C brands",
    "Loop Launch industries",
  ],
  openGraph: {
    title: "Who It Serves: Virtual CMO for Founders | Loop Launch",
    description:
      "Built for founders and lean teams who have time or staff to execute, but no senior CMO deciding what matters this week.",
    url: `${siteUrl}/who-it-serves`,
  },
};

const FAQS = [
  {
    q: "Which industries work best with Loopy?",
    a: "Loop Launch tested its frameworks across 23+ industries during its marketing service years, especially Fashion & Apparel, Food & Beverage, Beauty & Skincare, Tech & SaaS, Health & Fitness, Home & Decor, Education, and local services.",
  },
  {
    q: "Do I need an existing marketing team to use Loop Launch?",
    a: "No. Loopy is built both for solo founders with 45 to 60 minutes a day and for lean teams where someone already posts content or runs ads but lacks senior direction on what to prioritize.",
  },
  {
    q: "Which countries and markets does Loopy support?",
    a: "Loop Launch has worked with founders across India, UAE, Singapore, Vietnam, Australia, the US, the UK, and Europe. Loopy scopes Google research and channel advice to the actual market your business sells in.",
  },
  {
    q: "Who is Loop Launch not built for?",
    a: "If you want a done-for-you agency to shoot videos, design creatives, or manage daily ad accounts for you, a traditional agency is a better fit. Loopy gives you the CMO-grade decisions, angles, and weekly plan to execute faster.",
  },
];

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebPage",
      "@id": `${siteUrl}/who-it-serves#webpage`,
      "url": `${siteUrl}/who-it-serves`,
      "name": "Who It Serves: Virtual CMO for Founders | Loop Launch",
      "description": metadata.description,
      "isPartOf": { "@id": `${siteUrl}/#website` },
    },
    {
      "@type": "BreadcrumbList",
      "itemListElement": [
        { "@type": "ListItem", "position": 1, "name": "Home", "item": siteUrl },
        { "@type": "ListItem", "position": 2, "name": "Who it serves", "item": `${siteUrl}/who-it-serves` },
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

export default function WhoItServesPage() {
  const waitlistOn = isWaitlistOn();

  return (
    <ProductShell currentPath="/who-it-serves">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      {/* ─── Hero ─── */}
      <section className="lp-band lp-band--hero">
        <div className="lp-wrap lp-hero-grid">
          <div>
            <h1 className="lp-h1">
              A Virtual CMO
              <br />
              for lean founders.
            </h1>
            <p className="lp-lead mt-6">
              You already built a real product, and you can put in 45 minutes a day or hand tasks to a small team. What
              you don&apos;t have yet is a senior CMO deciding what actually deserves this week&apos;s effort.
            </p>
            <div className="lp-actions">
              <Link href="/#hero-section" className="lp-btn lp-btn--primary">
                {waitlistOn ? "Join the waitlist" : "Start your analysis"}
              </Link>
              <Link href="/how-it-works" className="lp-textlink">
                See how Loopy works <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>

          <div className="lp-ui" data-ui>
            <div className="lp-ui__head">
              <b>Founder profile · Who gets the most value</b>
              <span className="lp-pill lp-pill--purple">23+ industries tested</span>
            </div>
            <ul className="lp-ui__list">
              <li className="lp-ui__item">
                <strong className="text-[#f4f4f5]">Early to growing brands (Idea to 3+ years)</strong>
                <p className="mt-1 text-[#a1a1aa]">
                  Ready to move from random posting to a repeatable positioning wedge and weekly sprint.
                </p>
              </li>
              <li className="lp-ui__item">
                <strong className="text-[#f4f4f5]">Founders, solo marketers &amp; small teams</strong>
                <p className="mt-1 text-[#a1a1aa]">
                  Have hands to ship content, landing pages, or outreach, without a full-time CMO salary.
                </p>
              </li>
              <li className="lp-ui__item">
                <strong className="text-[#f4f4f5]">Global &amp; local markets</strong>
                <p className="mt-1 text-[#a1a1aa]">
                  Localized search intelligence across India, UAE, Singapore, US, UK, Australia, and Europe.
                </p>
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* ─── Interactive Industry Playbook ─── */}
      <section className="lp-band lp-band--surface" aria-labelledby="industries-heading">
        <div className="lp-wrap">
          <h2 className="lp-h2" id="industries-heading">
            Built across 23+ industries.
          </h2>
          <p className="lp-lead mt-4">
            Before building Loopy, Loop Launch ran marketing by hand for 43+ founders. Pick a category below to see how
            our virtual CMO diagnoses the real bottleneck.
          </p>

          <IndustryPlaybookExplorer />

          <div className="lp-gallery lp-gallery--2">
            <figure className="lp-shot">
              <Image
                src="/by-hand/06.webp"
                alt="Loop Launch results across 23+ industries including food and beverage, clothing, e-commerce, education, travel, tech and SaaS"
                width={960}
                height={1280}
                sizes="(min-width: 760px) 46vw, 100vw"
              />
              <figcaption>Tested across 23+ industries: food and beverage, fashion, e-commerce, education, travel, tech and SaaS.</figcaption>
            </figure>
            <figure className="lp-shot">
              <Image
                src="/by-hand/07.webp"
                alt="43+ founders served by Loop Launch across India, UAE, Singapore, Vietnam, Australia, the US, the UK and Europe"
                width={960}
                height={1280}
                sizes="(min-width: 760px) 46vw, 100vw"
              />
              <figcaption>43+ founders served across India, UAE, Singapore, Vietnam, Australia, the US, the UK and Europe.</figcaption>
            </figure>
          </div>
        </div>
      </section>

      {/* ─── Who It Fits vs Who It Doesn't ─── */}
      <section className="lp-band" aria-labelledby="fit-heading">
        <div className="lp-wrap">
          <h2 className="lp-h2" id="fit-heading">
            When Loopy is the right call.
          </h2>
          <p className="lp-lead mt-4">
            A clear boundary keeps your marketing honest, whether you need a virtual CMO or a hands-on production team.
          </p>

          <div className="lp-rows lp-rows--2col">
            <article className="lp-panel">
              <h3 className="lp-h3">Best fit for Loop Launch</h3>
              <ul className="mt-4 space-y-3 text-[#a1a1aa]">
                <li>
                  <strong className="text-[#f4f4f5] font-medium">Founders wearing the marketing hat:</strong> you know
                  your product deeply, but spend hours guessing what to post or fix first.
                </li>
                <li>
                  <strong className="text-[#f4f4f5] font-medium">Teams with execution but no direction:</strong> you
                  have a social manager, freelancer, or agency executing tasks without a clear positioning angle.
                </li>
                <li>
                  <strong className="text-[#f4f4f5] font-medium">Brands burned by generic help:</strong> you paid for
                  advice or prompted AI and got templates that could belong to any competitor.
                </li>
              </ul>
            </article>

            <article className="lp-panel">
              <h3 className="lp-h3">When to hire an agency instead</h3>
              <ul className="mt-4 space-y-3 text-[#a1a1aa]">
                <li>
                  <strong className="text-[#f4f4f5] font-medium">Zero execution time on your side:</strong> if nobody
                  on your team can film clips, update a product page, or send outreach for 45 minutes a day.
                </li>
                <li>
                  <strong className="text-[#f4f4f5] font-medium">Full production outsourcing:</strong> when you
                  specifically need external studio shoots, media buying management, and PR retainers.
                </li>
                <li>
                  <strong className="text-[#f4f4f5] font-medium">Still useful alongside an agency:</strong> many
                  founders use Loopy to audit whether their agency&apos;s plan actually matches live market reality.
                </li>
              </ul>
            </article>
          </div>

          <div className="mt-8 flex flex-wrap gap-6">
            <Link href="/virtual-cmo" className="lp-textlink">
              Read about Loopy, the Virtual CMO <span aria-hidden="true">→</span>
            </Link>
            <Link href="/how-it-works" className="lp-textlink">
              Walk through the 4-stage pipeline <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
      </section>

      {/* ─── FAQ ─── */}
      <section className="lp-band lp-band--surface" aria-labelledby="who-faq-heading">
        <div className="lp-wrap">
          <h2 className="lp-h2" id="who-faq-heading">
            Questions from founders.
          </h2>
          <div className="lp-faq">
            {FAQS.map((item) => (
              <details key={item.q} name="who-faq">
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
