import { wordsIn } from "./book.ts";
import type { Range } from "./ports.ts";

/**
 * Goes up when the same readings would be said or checked otherwise: where a reading goes in its sentence, or how what is heard
 * inside one is compared. Only the chapters that have a reading are then made again.
 */
export const FORMULA_RULES = 1;

/** Said instead of a formula that nobody could follow by ear. */
export const NOTICE = "see the formula on screen";

/** What is said in place of a piece of a sentence, in characters (code points). An empty piece is where an image is. */
export type Said = Range & { say: string };
/** In order. What is said before and after the sentence belongs to formulas that stand between paragraphs. */
export type Sayings = { before?: string[]; inside?: Said[]; after?: string[] };

/** A sentence as it is said, with readings where its formulas are. The screen never shows it. */
export type Spoken = {
  text: string;
  words: Range[];
  /** Which stretches of the text are readings. */
  readings: Range[];
  /** Turns the places of its words into those of the written ones. */
  placesOf(places: (Range | undefined)[]): (Range | undefined)[];
};

const SPEAKS_OR_BRACKETS = /[\p{L}\p{N}()[\]{}]/u;
/** Nothing goes between a reading and these. */
const CLOSES = /[\s.,;:!?…)\]}”’"'-]/u;
const OPENS = /[\s([{“‘"'—–/-]/u;
/** How a sentence ends when what follows needs no comma. */
const PAUSES = /[.!?…:;,—–]["'”’»)\]]*$/u;

/** How a sentence is said, and how its words match the written ones. */
export function spokenForm(written: string, { before = [], inside = [], after = [] }: Sayings): Spoken {
  const characters = [...written];
  const writtenWords = wordsIn(written);
  const said: string[] = [];
  const readings: Range[] = [];
  /** Where each written word is: where it starts in what is said, or which reading took its place. */
  const starts: (number | Range | undefined)[] = writtenWords.map(() => undefined);
  /** Nothing was said since the last notice. */
  let noticed = false;
  /** The last thing said was a reading, and nothing at all came after it. */
  let justRead = false;
  const add = (text: string) => void said.push(...text);

  const read = (say: string, separator: string): Range | undefined => {
    if (say === NOTICE && noticed) return undefined;
    if (said.length) add(separator);
    if (said.length && !/\s/.test(said.at(-1)!) && !OPENS.test(said.at(-1)!)) add(" ");
    const range = { from: said.length, to: said.length + [...say].length };
    add(say);
    readings.push(range);
    [noticed, justRead] = [say === NOTICE, true];
    return range;
  };
  let [copied, word] = [0, 0];
  const copyUntil = (end: number) => {
    const piece = characters.slice(copied, end);
    if (!piece.length) return;
    if (justRead && !CLOSES.test(piece[0]!)) add(" ");
    for (; word < writtenWords.length && writtenWords[word]!.from < end; word++) starts[word] = said.length + writtenWords[word]!.from - copied;
    // Not all at once: a very long sentence would be too many arguments.
    for (const character of piece) said.push(character);
    // A bracket would be left without its pair.
    if (SPEAKS_OR_BRACKETS.test(piece.join(""))) noticed = false;
    [copied, justRead] = [end, false];
  };

  for (const say of before) read(say, readings.length ? "," : "");
  if (readings.length) {
    add(". ");
    justRead = false;
  }
  for (const { from, to, say } of placedOutside(inside, writtenWords)) {
    copyUntil(from);
    // Without the punctuation between two notices, when the second is left out.
    if (say === NOTICE && noticed) [said.length, justRead] = [readings.at(-1)!.to, true];
    const range = read(say, justRead ? "," : "");
    if (word < writtenWords.length && writtenWords[word]!.from < to) starts[word++] = range;
    while (word < writtenWords.length && writtenWords[word]!.from < to) word++;
    copied = Math.max(copied, to);
  }
  copyUntil(characters.length);
  const between = readings.length;
  const pauses = PAUSES.test(said.join(""));
  for (const say of after) read(say, readings.length === between && pauses ? "" : ",");
  if (readings.length > between) add(".");

  const text = said.join("");
  const words = wordsIn(text);
  /** Which spoken words each written one is, from the first to the last. */
  const spans = starts.map((start) => {
    if (start === undefined) return undefined;
    const { from, to } = typeof start === "number" ? { from: start, to: start + 1 } : start;
    const first = firstEndingAfter(words, from);
    const last = typeof start === "number" ? first : firstEndingAfter(words, to - 1);
    return words[first] && words[first].from < to ? { first, last } : undefined;
  });
  return {
    text,
    words,
    readings,
    placesOf: (places) =>
      spans.map((span) => {
        const found = span ? places.slice(span.first, span.last + 1).filter((place) => place !== undefined) : [];
        return found.length ? { from: found[0]!.from, to: found.at(-1)!.to } : undefined;
      }),
  };
}

/** In order, and moved after the word or the formula that they would cut. */
function placedOutside(inside: Said[], words: Range[]): Said[] {
  let [end, word] = [0, 0];
  return inside
    .toSorted((a, b) => a.from - b.from || a.to - b.to)
    .map((one) => {
      let from = Math.max(one.from, end);
      if (one.from === one.to) {
        while (word < words.length && words[word]!.to <= from) word++;
        const cut = words[word];
        if (cut && cut.from < from) from = cut.to;
      }
      end = Math.max(from, one.to);
      return { ...one, from, to: end };
    });
}

/** The first of some words in order that ends after a place, found by halves. */
function firstEndingAfter(words: Range[], place: number): number {
  let [low, high] = [0, words.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (words[middle]!.to > place) high = middle;
    else low = middle + 1;
  }
  return low;
}
