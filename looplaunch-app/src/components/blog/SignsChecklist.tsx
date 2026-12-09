"use client";

import { useState } from "react";

/** A list the reader can tick against their own week, with a running count. Plain checkboxes, so it works by keyboard too. */
export function SignsChecklist({ items }: { items: string[] }) {
  const [ticked, setTicked] = useState<boolean[]>(() => items.map(() => false));
  const count = ticked.filter(Boolean).length;

  return (
    <div className="post-signs">
      <ul className="post-signs-list">
        {items.map((item, i) => (
          <li key={item}>
            <label>
              <input
                type="checkbox"
                checked={ticked[i]}
                onChange={(e) => setTicked((prev) => prev.map((v, j) => (j === i ? e.target.checked : v)))}
              />
              <span>{item}</span>
            </label>
          </li>
        ))}
      </ul>
      <p className="post-signs-count" aria-live="polite" data-shown={count > 0 ? "" : undefined}>
        {count > 0 ? `${count} of ${items.length} sound like your week.` : " "}
      </p>
    </div>
  );
}
