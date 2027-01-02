import { createHash } from "node:crypto";
import type { BookContent, Formula, Illustration, Line, Picture, Range, Run, Script, Unread } from "./ports.ts";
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
  /** What is shown there besides the text. Apart, because nothing about it changes the text, nor where its sentences are. */
  illustrations: Illustrations;
};
export type Illustrations = {
  /** What is shown inside each sentence, by its position. Only for those that have something, which can be `scripts` alone, with nothing in `shown`. */
  inside: ReadonlyMap<number, Inside>;
  /** What is shown outside them, in order, with the index of the block that each one comes before. */
  between: { before: number; shown: Illustration }[];
};
/** `offset` is how many characters (code points) of the sentence come before it. */
export type Inside = { scripts?: Script[]; shown: { offset: number; shown: Picture | Formula }[] };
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
  const charactersUntil = characterCounter(text);
  return Array.from(text.matchAll(WORD), ({ index, 0: word }) => ({ from: charactersUntil(index), to: charactersUntil(index + word.length) }));
}

/** Counts the characters (code points) of a text before a UTF-16 offset. Offsets must not go back, so that all of them take one pass. */
function characterCounter(text: string): (end: number) => number {
  let [unit, character] = [0, 0];
  return (end) => {
    for (const { length } of text.slice(unit, end)) {
      unit += length;
      character++;
    }
    return character;
  };
}

/** A block as it is shown when nobody reads it aloud, such as a caption. Undefined when nothing is left to show. */
export function lineOf(block: Run[]): Line | undefined {
  const { text, scripts } = readable(block);
  return text ? { text, ...scriptsIn(text, { from: 0, to: text.length }, scripts) } : undefined;
}

/** Two lines as one, with a space between them. */
export function joinLines(first: Line, second: Line): Line {
  const moved = [...first.text].length + 1;
  const scripts = [...(first.scripts ?? []), ...(second.scripts ?? []).map(({ from, to, type }) => ({ from: from + moved, to: to + moved, type }))];
  return { text: `${first.text} ${second.text}`, ...(scripts.length && { scripts }) };
}

/** The scripts of a piece of a text, counted in characters from its start. All of them in UTF-16 units of the whole text. */
function scriptsIn(text: string, { from, to }: Range, scripts: Script[]): { scripts?: Script[] } {
  const count = characterCounter(text.slice(from, to));
  const found = scripts.map((script) => ({ from: count(Math.max(script.from, from) - from), to: count(Math.min(script.to, to) - from), type: script.type }));
  return found.length ? { scripts: found } : {};
}

type Readable = {
  text: string;
  /** Where each UTF-16 unit of the text came from in the block. */
  origins: number[];
  /** In UTF-16 units of the text, in order, and without spaces at their ends. */
  scripts: Script[];
  shown: { offset: number; shown: Picture | Formula }[];
};

function readable(block: Run[]): Readable {
  let text = "";
  const origins: number[] = [];
  const scripts: Script[] = [];
  const shown: Readable["shown"] = [];
  let offset = 0;
  let afterSpace = true;
  for (const run of block) {
    if (run.shown) shown.push({ offset: text.length, shown: run.shown });
    let inked: Range | undefined;
    for (let i = 0; !run.silent && i < run.text.length; i++) {
      const unit = run.text[i]!;
      if (INVISIBLE.test(unit)) continue;
      const space = /[\s\u0085]/.test(unit);
      if (space && afterSpace) continue;
      afterSpace = space;
      text += space ? " " : unit;
      origins.push(offset + i);
      if (!space) inked = { from: inked?.from ?? text.length - 1, to: text.length };
    }
    offset += run.text.length;
    if (!run.script || !inked) continue;
    const last = scripts.at(-1);
    if (last?.to === inked.from && last.type === run.script) last.to = inked.to;
    else scripts.push({ ...inked, type: run.script });
  }
  return { text: text.trimEnd(), origins, scripts, shown };
}

/** Gives each sentence of a block what is shown inside it. One pass over all of it, however much there is. */
function insides({ text, scripts, shown }: Readable, sentences: [from: number, to: number][]): (Inside | undefined)[] {
  let [script, item] = [0, 0];
  return sentences.map(([from, to], i) => {
    while (script < scripts.length && scripts[script]!.to <= from) script++;
    const first = script;
    while (script < scripts.length && scripts[script]!.from < to) script++;
    const own = scriptsIn(text, { from, to }, scripts.slice(first, script));
    // One that goes on in the next sentence is of both.
    if (script > first && scripts[script - 1]!.to > to) script--;

    // What is between two sentences goes with the next one, and there is none after the last.
    const start = item;
    while (item < shown.length && (shown[item]!.offset < to || i === sentences.length - 1)) item++;
    const count = characterCounter(text.slice(from, to));
    const here = shown.slice(start, item).map((one) => ({ offset: count(Math.min(Math.max(one.offset - from, 0), to - from)), shown: one.shown }));
    return own.scripts || here.length ? { ...own, shown: here } : undefined;
  });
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
    const blocks: { offset: number; text: string; inside: Inside | undefined }[][] = [];
    const between: Illustrations["between"] = [];
    let passed = 0;
    const showUntil = (index: number) => {
      for (; passed < section.between.length && section.between[passed]!.before <= index; passed++) between.push({ before: blocks.length, shown: section.between[passed]!.shown });
    };
    for (const [index, block] of section.blocks.entries()) {
      showUntil(index);
      const raw = block.map((run) => run.text).join("");
      const read = readable(block);
      const { text, origins } = read;
      let done = 0;
      const ranges = splitSentences(text);
      const inside = insides(read, ranges);
      const sentences = ranges.map(([from, to], i) => {
        canonical.add(raw.slice(done, origins[from]));
        done = origins[from]!;
        return { offset: canonical.offset, text: text.slice(from, to), inside: inside[i] };
      });
      canonical.add(raw.slice(done));
      if (sentences.length) blocks.push(sentences);
      else for (const { shown } of read.shown) between.push({ before: blocks.length, shown });
    }
    showUntil(Infinity);
    return { section, start, blocks, between };
  });

  const result = drafts.map(({ section, start, blocks, between }) => {
    const inside = new Map<number, Inside>();
    return {
      title: section.title,
      start: canonical.positionAt(start),
      end: 0,
      words: blocks.flat().reduce((sum, { text }) => sum + countWords(text), 0),
      unread: section.unread,
      blocks: blocks.map((sentences) =>
        sentences.map((sentence) => {
          const at = canonical.positionAt(sentence.offset);
          if (sentence.inside) inside.set(at, sentence.inside);
          return { at, text: sentence.text };
        }),
      ),
      illustrations: { inside, between },
    };
  });
  const end = canonical.positionAt(canonical.offset);
  result.forEach((section, i) => (section.end = result[i + 1]?.start ?? end));
  return { fingerprint: canonical.fingerprint(), title, authors, language, sections: result };
}
