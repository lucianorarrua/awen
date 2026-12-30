import { stat } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";
import { writePackage } from "./book-package.ts";
import { toBook, visibleCharacters, type Book, type Section } from "./book.ts";
import { savedAnswer } from "./choice.ts";
import { CANCELLED, choose, type Terminal } from "./choose.ts";
import { languageTag } from "./language.ts";
import { heading, printable, rowsOf } from "./listing.ts";
import { Refusal, type BookReader, type Encode, type Narration, type Progress } from "./ports.ts";

/** Chapters are counted from 1, among those that are narrated. Both ends are included. */
export type ChapterRange = { first: number; last: number };

export type GenerateOptions = {
  translationLanguage: string;
  language: string | undefined;
  chapters: ChapterRange[] | undefined;
  output: string | undefined;
  binding: string | undefined;
};

type Tools = { reader: BookReader; progress: Progress; narration: Narration; encode: Encode };

/** Turns chapters of an inspected book into a Book Package. Without a terminal or numbers, it only lists them. */
export async function generate(path: string, options: GenerateOptions, { reader, progress, narration, encode }: Tools, terminal: Terminal): Promise<number> {
  const { stdin, stdout } = terminal;
  const content = await reader.read(path);
  const book = toBook(content);
  const narrated = await chosenBefore(book, progress, path);
  const language = options.language ?? languageTag(content.language);
  if (!language) throw new Refusal("The book does not say what language it is in, or not in a way that awen understands. Say it with --language, such as --language en.");

  let numbers: number[];
  if (options.chapters) numbers = numbersIn(options.chapters, narrated.length);
  else {
    const rows = rowsOf(narrated, (stdout.columns ?? 140) - 6).map((row, i) => `${`${i + 1}`.padStart(4)}  ${row}`);
    stdout.write(`${heading(book)}\n\n`);
    if (!stdin.isTTY || !stdout.isTTY) {
      stdout.write(`${rows.join("\n")}\n\nSay which chapters to generate, such as --chapters 1 or --chapters 1,3-5.\n`);
      return 0;
    }
    const answer = await choose(rows.map((row) => ({ row, chosen: false, disabled: false })), { question: "Which chapters should be generated?", enter: "generate", one: "chapter" }, terminal);
    if (!answer) {
      stdout.write("Nothing was generated.\n");
      return CANCELLED;
    }
    numbers = answer.flatMap((chosen, i) => (chosen ? [i + 1] : []));
  }

  const output = resolve(options.output ?? defaultName(path, numbers, narrated.length));
  const cover = await content.cover();
  if (!cover) stdout.write("The book has no cover that can be used, so the package has none.\n");
  stdout.write(`Generating ${numbers.length} of ${narrated.length} chapters. A long one can take a minute.\n`);
  await writePackage(output, {
    book,
    allChapters: narrated,
    chapters: numbers.map((number) => narrated[number - 1]!),
    details: { language, translationLanguage: options.translationLanguage, cover, binding: options.binding },
    narration,
    encode,
    onChapter: (chapter, durationMs) => stdout.write(`${`${narrated.indexOf(chapter) + 1}`.padStart(4)}  ${printable(chapter.title)}, ${clock(durationMs)}\n`),
  });
  const { size } = await stat(output);
  stdout.write(`Saved ${printable(output)} (${(size / 1e6).toLocaleString("en", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB).\nThere is no voice yet, so its audio is silence.\n`);
  return 0;
}

/** The sections that the person chose to narrate, which are the chapters. */
async function chosenBefore({ fingerprint, sections }: Book, progress: Progress, path: string): Promise<Section[]> {
  const choice = await progress.loadChoice(fingerprint);
  const answers = sections.map((section) => (section.words ? choice && savedAnswer(section, choice) : false));
  const chapters = sections.filter((_, i) => answers[i]);
  if (choice && chapters.length && !answers.includes(undefined)) return chapters;
  const reason = choice ? "This copy of the book is divided differently than when you chose what to narrate. Check it" : "Choose what to narrate";
  throw new Refusal(`${reason} first, in a terminal, with: awen inspect ${quoted(path)}`);
}

/** A path as it can be pasted in a shell. */
const quoted = (path: string): string => (/^[\w@%+=:,./-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`);

/** Reads a list such as `1,3-5`. */
export function parseChapters(text: string): ChapterRange[] {
  return text.split(",").map((part) => {
    const [, from, to = from] = /^\s*(\d{1,6})(?:\s*-\s*(\d{1,6}))?\s*$/.exec(part) ?? [];
    if (!from || Number(from) < 1 || Number(to) < Number(from)) throw new TypeError(`"${text}" does not say which chapters. Use numbers such as 2 or 1,3-5.`);
    return { first: Number(from), last: Number(to) };
  });
}

function numbersIn(ranges: ChapterRange[], count: number): number[] {
  const last = Math.max(...ranges.map(({ last }) => last));
  if (last > count) throw new Refusal(`There is no chapter ${last}: the book has ${count}. Leave out --chapters to see them.`);
  return Array.from({ length: count }, (_, i) => i + 1).filter((number) => ranges.some(({ first, last }) => number >= first && number <= last));
}

/** Named after the EPUB and the chapters. Most systems take up to 255 bytes, and the draft needs some. */
function defaultName(path: string, numbers: number[], count: number): string {
  const list = asRanges(numbers);
  const chapters = numbers.length === count ? "" : list.length <= 40 ? ` ${list}` : ` ${numbers.length} chapters`;
  let bytes = 0;
  const book = visibleCharacters(basename(path, extname(path))).filter((character) => (bytes += Buffer.byteLength(character)) <= 180);
  return `${book.join("")}${chapters}.awen`;
}

/** The opposite of `parseChapters`, for numbers in order. */
function asRanges(numbers: number[]): string {
  const ranges: ChapterRange[] = [];
  for (const number of numbers) {
    const previous = ranges.at(-1);
    if (previous?.last === number - 1) previous.last = number;
    else ranges.push({ first: number, last: number });
  }
  return ranges.map(({ first, last }) => (first === last ? `${first}` : `${first}-${last}`)).join(",");
}

function clock(ms: number): string {
  const seconds = Math.round(ms / 1000);
  const pair = (value: number) => `${value}`.padStart(2, "0");
  return `${Math.floor(seconds / 3600)}:${pair(Math.floor(seconds / 60) % 60)}:${pair(seconds % 60)}`;
}
