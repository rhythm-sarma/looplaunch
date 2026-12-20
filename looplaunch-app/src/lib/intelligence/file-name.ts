/** A download's name, like "loop-launch-acme-7-day-strategy-2026-11-22.pdf". */
export function downloadFileName(companyName: string, label: string, date: Date, extension: string): string {
  const slug = (s: string) =>
    s
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40);
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  return `${["loop-launch", slug(companyName), slug(label), day].filter(Boolean).join("-")}.${extension}`;
}
