/**
 * Video scripts written inside a chat answer ("### Script 1: …" over a list of "**What to say**: …"
 * lines), read into their parts so they can be laid out instead of shown as one long list. Nothing
 * is dropped: text before, between and after the scripts comes back too. No I/O.
 */

export interface AnswerScriptPart {
  label: string;
  text: string;
  /** Lines listed under it ("0:05, Build your store in minutes") */
  items: string[];
}

export interface AnswerScript {
  /** "Script 1", "Reel #1"; empty when its heading has no number */
  name: string;
  title: string;
  parts: AnswerScriptPart[];
  /** Anything written after its parts, before the next script */
  note: string;
}

export interface AnswerScripts {
  before: string;
  scripts: AnswerScript[];
  after: string;
}

// "### Script 1: Title", "**Reel #2: Title**"
const HEADING = /^\s*(?:#{1,6}\s*(?:\*\*)?|\*\*)\s*((?:script|video|reel|short)\s*#?\s*\d+)\b\s*[:.,-]?\s*(.*?)\s*$/i;
// "* **What to say**: …", "**What to say:** …"
const PART = /^ ?(?:[-*•]\s+)?\*\*([^*\n:]{2,48}?)\s*(?::\s*\*\*|\*\*\s*:)\s*(.*)$/;
// A script under a heading with no number ("### The Short Video Idea") is known by its parts
const ANY_HEADING = /^\s*(?:#{1,6}\s+(?:\*\*)?(.+?)(?:\*\*)?|\*\*([^*\n]+?):?\*\*)\s*$/;
const SCRIPT_PART = /opening shot|\bhook\b|what to (?:say|film)|voice-?over|on-?\s?screen text|call to action|\bcta\b|b-roll/i;
const ITEM = /^\s*[-*•]\s+(.*)$/;

/** The heading on this line, when a script's parts come straight after it. */
function unnumbered(lines: string[], i: number): string | null {
  const heading = lines[i].match(ANY_HEADING);
  if (!heading) return null;
  let known = 0;
  for (const line of lines.slice(i + 1)) {
    if (!line.trim() || (/^\s/.test(line) && ITEM.test(line))) continue;
    const part = line.match(PART);
    if (!part) break;
    if (SCRIPT_PART.test(part[1])) known++;
  }
  return known >= 3 ? (heading[1] ?? heading[2]).trim() : null;
}

/** The scripts in an answer, or null when it has none. `partial`: the answer is still being typed out. */
export function readAnswerScripts(content: string, partial = false): AnswerScripts | null {
  const before: string[] = [];
  const chunks: { name: string; title: string; lines: string[] }[] = [];
  const lines = content.split("\n");
  for (const [i, line] of lines.entries()) {
    const heading = line.match(HEADING);
    const title = heading ? null : unnumbered(lines, i);
    if (title) chunks.push({ name: "", title, lines: [] });
    else if (heading) chunks.push({ name: heading[1], title: heading[2].replace(/\*\*$/, "").trim(), lines: [] });
    else (chunks.at(-1)?.lines ?? before).push(line);
  }
  if (chunks.length === 0) return null;

  const scripts: AnswerScript[] = [];
  for (const [i, chunk] of chunks.entries()) {
    const parts: AnswerScriptPart[] = [];
    let end = chunk.lines.length;
    for (const [li, line] of chunk.lines.entries()) {
      if (!line.trim()) continue;
      const part = line.match(PART);
      const item = line.match(ITEM);
      if (part) parts.push({ label: part[1].trim(), text: part[2].trim(), items: [] });
      else if (item && parts.length > 0) parts[parts.length - 1].items.push(item[1].trim());
      else {
        end = li;
        break;
      }
    }
    const typing = partial && i === chunks.length - 1;
    // Not laid out as a script after all ("Video 1" over a paragraph): leave the whole answer as it is
    if (parts.length < 3 && !typing) return null;
    scripts.push({ name: chunk.name, title: chunk.title, parts, note: chunk.lines.slice(end).join("\n").trim() });
  }

  const last = scripts[scripts.length - 1];
  const after = last.note;
  last.note = "";
  return { before: before.join("\n").trim(), scripts, after };
}
