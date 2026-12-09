import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BlogShell } from "@/components/blog/BlogShell";
import { ArticleToc, ReadingProgress } from "@/components/blog/ArticleToc";
import { POSTS, formatPostDate, getPost } from "@/lib/blog/posts";
import { getSiteUrl } from "@/lib/seo";

type Props = { params: Promise<{ slug: string }> };

// Only the posts in src/lib/blog/posts.ts exist; any other /blog/<slug> is a 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return POSTS.map((post) => ({ slug: post.meta.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const post = getPost(slug);
  if (!post) return {};
  const { meta } = post;
  return {
    // The author's title tag as written, without the site's "| Loop Launch" suffix
    title: { absolute: meta.seoTitle },
    description: meta.description,
    alternates: { canonical: `/blog/${meta.slug}` },
    authors: [{ name: meta.author.name }],
    openGraph: {
      type: "article",
      title: meta.seoTitle,
      description: meta.description,
      url: `/blog/${meta.slug}`,
      publishedTime: meta.publishedAt,
      authors: [meta.author.name],
      siteName: "Loop Launch",
    },
    twitter: { card: "summary_large_image", title: meta.seoTitle, description: meta.description },
  };
}

export default async function BlogPostPage({ params }: Props) {
  const { slug } = await params;
  const post = getPost(slug);
  if (!post) notFound();
  const { meta, Body } = post;

  const siteUrl = getSiteUrl().replace(/\/+$/, "");
  const url = `${siteUrl}/blog/${meta.slug}`;
  // Structured data so search engines can show the article and its questions
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      headline: meta.seoTitle,
      description: meta.description,
      datePublished: meta.publishedAt,
      author: { "@type": "Person", name: meta.author.name, jobTitle: "Founder" },
      publisher: { "@type": "Organization", name: "Loop Launch", url: siteUrl },
      mainEntityOfPage: url,
      url,
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: meta.faq.map((item) => ({
        "@type": "Question",
        name: item.q,
        acceptedAnswer: { "@type": "Answer", text: item.a },
      })),
    },
  ];

  return (
    <BlogShell>
      <ReadingProgress targetId="post-article" />
      <article id="post-article">
        <header className="blog-wrap post-hero">
          <h1 className="post-title">
            {meta.headlineLines.map((line) => (
              <span key={line} className="post-title-line">
                <span>{line}</span>
              </span>
            ))}
          </h1>
          <p className="post-sub">{meta.subtitle}</p>
          <div className="post-byline">
            <div className="post-author">
              <span className="post-avatar" aria-hidden="true">
                {meta.author.initials}
              </span>
              <div>
                <p className="post-author-name">{meta.author.name}</p>
                <p className="post-muted">{meta.author.role}</p>
              </div>
            </div>
            <time className="post-muted" dateTime={meta.publishedAt}>
              {formatPostDate(meta.publishedAt)}
            </time>
            <p className="post-muted">{meta.readMinutes} minute read</p>
          </div>
        </header>

        <div className="blog-wrap post-grid">
          <div>
            <ArticleToc items={meta.toc} />
          </div>
          <div className="post-body">
            <Body />
          </div>
        </div>
      </article>
      <script
        type="application/ld+json"
        // JSON.stringify output only; "<" is escaped so the text can't close the script tag
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
    </BlogShell>
  );
}
