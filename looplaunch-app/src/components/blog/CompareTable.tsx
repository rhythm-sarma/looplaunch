export interface CompareRow {
  option: string;
  definedBy: string;
  get: string;
  giveUp: string;
}

/**
 * The "who does what" comparison. A real table on wide screens; on phones each row becomes its own
 * block with the column names written in. `highlight` marks the row the post is about.
 */
export function CompareTable({ rows, highlight, caption }: { rows: CompareRow[]; highlight?: string; caption: string }) {
  return (
    <div className="post-compare" data-reveal>
      <table className="compare">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Option</th>
            <th scope="col">Defined by</th>
            <th scope="col">What you get</th>
            <th scope="col">What you give up</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.option} className={row.option === highlight ? "is-highlight" : undefined}>
              <th scope="row" className="compare-option">
                {row.option}
              </th>
              <td className="compare-defined" data-label="Defined by">
                {row.definedBy}
              </td>
              <td className="compare-get" data-label="What you get">
                {row.get}
              </td>
              <td className="compare-give" data-label="What you give up">
                {row.giveUp}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
