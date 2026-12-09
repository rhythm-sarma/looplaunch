import type { FaqItem } from "@/lib/blog/types";

/** The post's questions, each one opening in place. The same list goes to search engines as FAQ data. */
export function Faq({ items }: { items: FaqItem[] }) {
  return (
    <div className="post-faq">
      {items.map((item) => (
        <details key={item.q} className="post-faq-item">
          <summary>
            <h3>{item.q}</h3>
            <span className="post-faq-icon" aria-hidden="true" />
          </summary>
          <p className="post-faq-a">{item.a}</p>
        </details>
      ))}
    </div>
  );
}
