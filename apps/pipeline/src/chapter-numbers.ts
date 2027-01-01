import { Refusal } from "./ports.ts";

/** Chapters are counted from 1, among those that are narrated. Both ends are included. */
type ChapterRange = { first: number; last: number };
/** Which chapters of a Book were asked for. */
export type Chapters = ChapterRange[] | "all";

/** Reads a list such as `1,3-5`, or `all`. */
export function parseChapters(text: string): Chapters {
  if (text.trim().toLowerCase() === "all") return "all";
  return text.split(",").map((part) => {
    const [, from, to = from] = /^\s*(\d{1,6})(?:\s*-\s*(\d{1,6}))?\s*$/.exec(part) ?? [];
    if (!from || Number(from) < 1 || Number(to) < Number(from)) throw new TypeError(`"${text}" does not say which chapters. Use numbers such as 2 or 1,3-5, or all.`);
    return { first: Number(from), last: Number(to) };
  });
}

export function numbersIn(chapters: Chapters, count: number): number[] {
  const ranges = chapters === "all" ? [{ first: 1, last: count }] : chapters;
  const last = Math.max(...ranges.map(({ last }) => last));
  if (last > count) throw new Refusal(`There is no chapter ${last}: the book has ${count}. Leave out --chapters to see them.`);
  return Array.from({ length: count }, (_, i) => i + 1).filter((number) => ranges.some(({ first, last }) => number >= first && number <= last));
}

/** The opposite of `parseChapters`, for numbers in order. */
export function asRanges(numbers: number[]): string {
  const ranges: ChapterRange[] = [];
  for (const number of numbers) {
    const previous = ranges.at(-1);
    if (previous?.last === number - 1) previous.last = number;
    else ranges.push({ first: number, last: number });
  }
  return ranges.map(({ first, last }) => (first === last ? `${first}` : `${first}-${last}`)).join(",");
}
