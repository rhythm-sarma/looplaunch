import type { ReactNode } from "react";

/**
 * Building blocks for writing a post. Each <PostSection> is one h2 and its content; its id is what
 * the table of contents links to, so keep it in step with the post's `toc`.
 */
export function PostSection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="post-section" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} data-reveal>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** A link to another site, opened in a new tab. */
export function Ext({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

/** A Hinglish line in the text, marked so screen readers and translators know what it is. */
export function Hinglish({ children }: { children: ReactNode }) {
  return (
    <i lang="hi-Latn" className="post-hinglish">
      {children}
    </i>
  );
}

/** A few short lines set large, each on its own line, rising in turn as they scroll into view. */
export function Statement({ lines }: { lines: string[] }) {
  return (
    <p className="post-statement">
      {lines.map((line, i) => (
        <span key={line} className="post-statement-line" data-reveal style={{ "--d": `${i * 90}ms` } as React.CSSProperties}>
          {line}{" "}
        </span>
      ))}
    </p>
  );
}

/** Large figures with what each one is and where it comes from. Only real, sourced numbers go here. */
export function Figures({ items }: { items: { value: string; label: string; source: string }[] }) {
  return (
    <dl className="post-figures">
      {items.map((item, i) => (
        <div key={item.value} className="post-figure" data-reveal style={{ "--d": `${i * 90}ms` } as React.CSSProperties}>
          <dt className="post-figure-label">
            {item.label}
            <span className="post-figure-source">{item.source}</span>
          </dt>
          <dd className="post-figure-value">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
