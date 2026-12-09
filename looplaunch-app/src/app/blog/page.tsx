import type { Metadata } from "next";
import Link from "next/link";
import { BlogShell } from "@/components/blog/BlogShell";
import { POSTS, formatPostDate } from "@/lib/blog/posts";

export const metadata: Metadata = {
  title: "Blog",
  description:
    "Marketing strategy for founders building a brand, from the team behind Loopy, the virtual CMO by Loop Launch.",
  alternates: { canonical: "/blog" },
};

export default function BlogIndexPage() {
  const [featured, ...rest] = POSTS;

  return (
    <BlogShell onIndex>
      <section className="blog-wrap blog-index-hero" aria-labelledby="blog-title">
        <h1 id="blog-title" className="blog-index-title">
          <span className="post-title-line">
            <span>Loop Launch blog</span>
          </span>
        </h1>
        <p className="blog-index-sub">
          Marketing strategy for founders building a brand, from the team behind Loopy, your virtual CMO.
        </p>
      </section>

      <section className="blog-wrap" aria-labelledby="blog-posts">
        <h2 id="blog-posts" className="sr-only">
          Posts
        </h2>

        {/* The whole card is one link, so the title, the button and the purple panel all open the post */}
        {featured && (
          <article>
            <Link
              href={`/blog/${featured.meta.slug}`}
              className="blog-feature"
              aria-labelledby={`post-${featured.meta.slug}`}
            >
              <div className="blog-feature-text">
                <h3 id={`post-${featured.meta.slug}`} className="blog-feature-title">
                  {featured.meta.headlineLines.join(" ")}
                </h3>
                <p className="blog-feature-sub">{featured.meta.subtitle}</p>
                <p className="blog-feature-desc">{featured.meta.description}</p>
                <p className="blog-feature-meta">
                  <span>
                    {featured.meta.author.name}, {featured.meta.author.role}
                  </span>
                  <time dateTime={featured.meta.publishedAt}>{formatPostDate(featured.meta.publishedAt)}</time>
                  <span>{featured.meta.readMinutes} minute read</span>
                </p>
                <span className="blog-btn blog-feature-cta">Read the post</span>
              </div>
              <p className="blog-feature-excerpt">
                {featured.meta.excerpt.map((line) => (
                  <span key={line}>{line}</span>
                ))}
              </p>
            </Link>
          </article>
        )}

        {rest.length > 0 && (
          <ol className="blog-list">
            {rest.map(({ meta }) => (
              <li key={meta.slug}>
                <Link href={`/blog/${meta.slug}`} className="blog-row" aria-labelledby={`post-${meta.slug}`}>
                  <h3 id={`post-${meta.slug}`}>{meta.seoTitle}</h3>
                  <p>{meta.description}</p>
                  <p className="blog-feature-meta">
                    <span>{meta.author.name}</span>
                    <time dateTime={meta.publishedAt}>{formatPostDate(meta.publishedAt)}</time>
                    <span>{meta.readMinutes} minute read</span>
                  </p>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </section>
    </BlogShell>
  );
}
