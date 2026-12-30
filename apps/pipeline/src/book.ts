import { createHash } from "node:crypto";
import type { BookContent, Range, Unread, Run } from "./ports.ts";
import { splitSentences } from "./sentences.ts";

/** Everything derived from a Book's text. Positions count the characters of the canonical text. */
export type Book = { fingerprint: string; title: string; authors: string[]; language: string; sections: Section[] };
export type Section = {
  title: string;
  /** Where it starts in the canonical text, and where the next one starts. */
  start: number;
  end: number;
  /** Counts only what would be read aloud. */
  words: number;
  unread: Unread;
  /** The sentences of each paragraph, heading and so on. Those with nothing to read aloud are not here. */
  blocks: Sentence[][];
};
export type Sentence = { at: number; text: string };

/**
 * Characters left out of the canonical text: spaces, and those that nobody sees.
 * Part of the fingerprint's rules in `docs/spec/book-text.md`, so it can never change.
 */
const UNCOUNTED = /[\u0009-\u000D\u0020\u0085\u00A0\u00AD\u061C\u1680\u2000-\u200B\u200E\u200F\u2028-\u202F\u205F\u2060\u2066-\u2069\u3000\uFE0E\uFE0F\uFEFF]/;

/** Characters that nobody sees, dropped from what is read and shown. */
export const INVISIBLE = /[\u00AD\u200B\u2060\uFEFF]/;

const CHARACTERS = new Intl.Segmenter("en", { granularity: "grapheme" });

/** What a person sees as one character, such as an emoji made of several, from the start of a text. For titles only: positions count code points. */
export const visibleCharacters = (text: string, most = Infinity): string[] =>
  CHARACTERS.segment(text)[Symbol.iterator]().take(most).map(({ segment }) => segment).toArray();

/** Characters that may join the one before them when the text is composed. */
const JOINS_PREVIOUS = /[\p{M}\u1160-\u11FF\u{16D63}-\u{16D6A}]/u;

/** A block as it is read aloud: silent runs and invisible characters gone, spaces collapsed. */
export const readableText = (block: Run[]): string => readable(block).text;

const WORD = /[\p{L}\p{M}\p{N}]+(?:['’\-.,][\p{L}\p{M}\p{N}]+)*/gu;

export const countWords = (text: string): number => text.match(WORD)?.length ?? 0;

/** Where each word of a text starts and ends, in characters (code points). */
export function wordsIn(text: string): Range[] {
  let [unit, character] = [0, 0];
  const charactersUntil = (end: number): number => {
    for (const { length } of text.slice(unit, end)) {
      unit += length;
      character++;
    }
    return character;
  };
  return Array.from(text.matchAll(WORD), ({ index, 0: word }) => ({ from: charactersUntil(index), to: charactersUntil(index + word.length) }));
}

/** Also says where each UTF-16 unit of the readable text came from in the block. */
function readable(block: Run[]): { text: string; origins: number[] } {
  let text = "";
  const origins: number[] = [];
  let offset = 0;
  let afterSpace = true;
  for (const run of block) {
    for (let i = 0; !run.silent && i < run.text.length; i++) {
      const unit = run.text[i]!;
      if (INVISIBLE.test(unit)) continue;
      const space = /[\s\u0085]/.test(unit);
      if (space && afterSpace) continue;
      afterSpace = space;
      text += space ? " " : unit;
      origins.push(offset + i);
    }
    offset += run.text.length;
  }
  return { text: text.trimEnd(), origins };
}

/** The Book's text as it is hashed, built piece by piece. */
class CanonicalText {
  #text = "";
  /** A place where composing the text before it and after it separately changes nothing. */
  #anchor = { offset: 0, position: 0 };

  add(text: string): void {
    for (const character of text) if (!UNCOUNTED.test(character)) this.#text += character;
  }

  /** How many characters the composed text has up to an offset. Offsets must not go back. */
  positionAt(offset: number): number {
    const position = this.#anchor.position + [...this.#text.slice(this.#anchor.offset, offset).normalize("NFC")].length;
    const next = this.#text.codePointAt(offset);
    if (next !== undefined && !JOINS_PREVIOUS.test(String.fromCodePoint(next))) this.#anchor = { offset, position };
    return position;
  }

  get offset(): number {
    return this.#text.length;
  }

  fingerprint(): string {
    return `1-${createHash("sha256").update(this.#text.normalize("NFC"), "utf8").digest("hex")}`;
  }
}

export function toBook({ title, authors, language, sections }: BookContent): Book {
  const canonical = new CanonicalText();
  // Positions need the text that follows them, so offsets are collected first.
  const drafts = sections.map((section) => {
    const start = canonical.offset;
    const blocks: { offset: number; text: string }[][] = [];
    for (const block of section.blocks) {
      const raw = block.map((run) => run.text).join("");
      const { text, origins } = readable(block);
      let done = 0;
      const sentences = [];
      for (const [from, to] of splitSentences(text)) {
        canonical.add(raw.slice(done, origins[from]));
        done = origins[from]!;
        sentences.push({ offset: canonical.offset, text: text.slice(from, to) });
      }
      canonical.add(raw.slice(done));
      if (sentences.length) blocks.push(sentences);
    }
    return { section, start, blocks };
  });

  const result = drafts.map(({ section, start, blocks }) => ({
    title: section.title,
    start: canonical.positionAt(start),
    end: 0,
    words: blocks.flat().reduce((sum, { text }) => sum + countWords(text), 0),
    unread: section.unread,
    blocks: blocks.map((sentences) => sentences.map(({ offset, text }) => ({ at: canonical.positionAt(offset), text }))),
  }));
  const end = canonical.positionAt(canonical.offset);
  result.forEach((section, i) => (section.end = result[i + 1]?.start ?? end));
  return { fingerprint: canonical.fingerprint(), title, authors, language, sections: result };
}
