/**
 * Parses human page-range input like "1-3, 5, 8-10" into 0-based page indexes.
 *
 * Accepts Arabic-Indic digits (١٢٣) and the Arabic comma (،) so Arabic users
 * can type naturally. Throws RangeError on anything malformed or out of bounds,
 * which the UI turns into a friendly message.
 */

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

function normalize(input: string): string {
  return input
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "") // direction marks pasted from Arabic text
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))) // Persian/Urdu digits
    .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)))
    .replace(/[،؛]/g, ",")
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, "");
}

/** Returns one array of 0-based indexes per comma-separated group. */
export function parseRangeGroups(input: string, pageCount: number): number[][] {
  const text = normalize(input);
  if (!text) throw new RangeError("empty");

  return text.split(",").filter(Boolean).map((part) => {
    const match = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!match) throw new RangeError(`bad part: ${part}`);

    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : start;
    if (start < 1 || end > pageCount || start > end) {
      throw new RangeError(`out of bounds: ${part}`);
    }
    return Array.from({ length: end - start + 1 }, (_, i) => start - 1 + i);
  });
}

/** Flattened, de-duplicated, sorted set of 0-based indexes. */
export function parsePageSet(input: string, pageCount: number): number[] {
  const all = parseRangeGroups(input, pageCount).flat();
  return [...new Set(all)].sort((a, b) => a - b);
}
