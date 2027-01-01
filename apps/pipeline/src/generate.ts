import { stat } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";
import { alignedNarration, type AlignedChapter } from "./alignment.ts";
import { checkDestination, writePackage } from "./book-package.ts";
import { toBook, visibleCharacters, type Book, type Section } from "./book.ts";
import { savedAnswer } from "./choice.ts";
import { CANCELLED, choose, type Terminal } from "./choose.ts";
import { cleaningUp } from "./cleanup.ts";
import { languageTag } from "./language.ts";
import { heading, printable, rowsOf } from "./listing.ts";
import { narrationWith, type Told } from "./narration.ts";
import { checkEncoder, type Environment } from "./opus.ts";
import { estimator } from "./progress-line.ts";
import { namesIn } from "./spoken-words.ts";
import { translate, type TranslationRun } from "./translation.ts";
import { Refusal, Unsayable, type Aligner, type BookContent, type BookNarration, type BookReader, type Decoder, type Encode, type Translator, type NarrationModel, type Progress, type Transcriber } from "./ports.ts";

/** Chapters are counted from 1, among those that are narrated. Both ends are included. */
export type ChapterRange = { first: number; last: number };

export type GenerateOptions = {
  translationLanguage: string;
  language: string | undefined;
  chapters: ChapterRange[] | undefined;
  output: string | undefined;
  binding: string | undefined;
  /** For the chapters of this run. By default, the one chosen for the Book. */
  decoder: Decoder | undefined;
};

type Tools = { reader: BookReader; progress: Progress; model: NarrationModel; transcriber: Transcriber; aligner: Aligner; translator: Translator; encode: Encode };

/** Translates and narrates chapters of an inspected book into a Book Package. Without a terminal or numbers, it only lists them. */
export async function generate(path: string, options: GenerateOptions, { reader, progress, model, transcriber, aligner, translator, encode }: Tools, terminal: Terminal & { env: Environment }): Promise<number> {
  const { stdin, stdout } = terminal;
  const content = await reader.read(path);
  const book = toBook(content);
  const narrated = await chosenBefore(book, progress, path);
  const language = languageOf(content, options.language);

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

  const chosen = await progress.loadNarration(book.fingerprint);
  if (!chosen) throw new Refusal(`Choose the Narrator first, with: awen narrator ${quoted(path)}`);
  const { narrator } = chosen;
  if (!model.voices.some(({ name }) => name === narrator)) throw new Refusal(`The Narrator of this book is ${narrator}, and there is no such voice. Choose another with: awen narrator ${quoted(path)}`);
  const decoder = options.decoder ?? chosen.decoder;
  await model.check(language, decoder);
  await transcriber.check();
  await aligner.check();
  await checkEncoder(terminal.env);

  const output = resolve(options.output ?? defaultName(path, numbers, narrated.length));
  // Before asking the language model, which uses up a limit, and the narration, which takes hours.
  await checkDestination(output);
  const cover = await content.cover();
  if (!cover) stdout.write("The book has no cover that can be used, so the package has none.\n");
  const chapters = numbers.map((number) => narrated[number - 1]!);
  warnAboutOthers(chosen, narrated, chapters, stdout);
  stdout.write(`Generating ${numbers.length} of ${narrated.length} chapters, read by ${narrator}${decoder === "full" ? " with the full decoder" : ""}.\n`);

  // Before the narration, which takes hours: a limit or a missing login is found out in minutes.
  const translation = await cleaningUp(
    () => {
      translator.close();
      // What comes next may be an error, which would follow the progress on its line.
      if (stdout.isTTY) stdout.write("\r\x1b[K");
    },
    () =>
      translate({
        book,
        chapters,
        language,
        translationLanguage: options.translationLanguage,
        translator,
        progress,
        onStart: (left) => stdout.write(`${translator.notice}\nTranslating ${left} ${left === 1 ? "sentence" : "sentences"}.\n`),
        onProgress: (done, of) => {
          if (stdout.isTTY) stdout.write(`\r\x1b[K  ${done} of ${of} sentences translated${done === of ? "\n" : ""}`);
          else if (done === of || done % 25 === 0) stdout.write(`  ${done} of ${of} sentences translated\n`);
        },
      }),
  );
  reportTranslation(translation, narrated, stdout);

  const line = estimator(chapters.flatMap(({ blocks }) => blocks.flat()), stdout);
  const check = checkList();
  const said = narrationWith(model, progress, { fingerprint: book.fingerprint, voice: narrator, decoder }, {
    transcriber,
    // From the whole Book, so that which chapters are generated changes nothing.
    names: namesIn(book.sections.flatMap(({ blocks }) => blocks.flat().map(({ text }) => text))),
    onPassage(passage) {
      line.passage(passage);
      check.passage(passage);
    },
  });
  const closeSpeech = () => {
    model.close();
    transcriber.close();
  };
  const aligned: AlignedChapter[] = [];
  const narration = alignedNarration(said, aligner, progress, book.fingerprint, {
    // Both start again by themselves for the next chapter. All three at once may not fit in memory.
    beforeAligning() {
      closeSpeech();
      line.modelClosed();
    },
    onProgress(done, of) {
      if (stdout.isTTY) stdout.write(`\r\x1b[K  words of ${done} of ${of} passages placed`);
      else if (!done) stdout.write(`  Placing the words of ${of} ${of === 1 ? "passage" : "passages"}.\n`);
    },
    onChapter: (chapter) => aligned.push(chapter),
  });
  let done = 0;
  await cleaningUp(
    () => {
      closeSpeech();
      aligner.close();
      // What comes next may be an error, which would follow the progress on its line.
      line.clear();
    },
    () =>
      writePackage(output, {
        book,
        allChapters: narrated,
        chapters,
        details: { language, translationLanguage: options.translationLanguage, cover, binding: options.binding },
        narration,
        translationOf: translation.translationOf,
        encode,
        onChapter: (chapter, durationMs) => {
          line.clear();
          check.chapter(narrated.indexOf(chapter) + 1);
          stdout.write(`${`${narrated.indexOf(chapter) + 1}`.padStart(4)}  ${printable(chapter.title)}, ${clock(durationMs)}\n`);
          done++;
        },
      }).catch((error: unknown) => {
        throw error instanceof Unsayable ? new Unsayable(error.reason, ` of chapter ${numbers[done]}${error.where}`) : error;
      }),
  );
  // Read again: hours may have passed, and another Narrator may have been chosen meanwhile.
  const latest = (await progress.loadNarration(book.fingerprint)) ?? chosen;
  const made = new Set(chapters.map(({ start }) => start));
  const others = latest.chapters.filter(({ start }) => !made.has(start));
  await progress.saveNarration(book.fingerprint, { ...latest, chapters: [...others, ...[...made].map((start) => ({ start, narrator, decoder }))] });
  const { size } = await stat(output);
  stdout.write(`Saved ${printable(output)} (${(size / 1e6).toLocaleString("en", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB).\n`);
  reportAlignment(aligned, numbers, stdout);
  check.report(stdout);
  return 0;
}

/** How much is shown of a passage to listen to, or of a sentence without a full translation: characters of its text and of each difference, and how many of these. */
const SHOWN = { text: 200, words: 60, differences: 8 };

function clipped(text: string, most: number): string {
  const start = visibleCharacters(text, most + 1);
  return start.length > most ? `${start.slice(0, most).join("").trimEnd()}…` : text;
}

/** What translating used, and what it could not complete. */
function reportTranslation({ requests, tokens, incomplete }: TranslationRun, narrated: Section[], stdout: Terminal["stdout"]): void {
  const count = (n: number) => n.toLocaleString("en");
  if (requests) stdout.write(`Translated in ${requests} ${requests === 1 ? "request" : "requests"}, which read ${count(tokens.input)} tokens and wrote ${count(tokens.output)}.\n`);
  if (!incomplete.length) return;
  const numberOf = new Map(narrated.map((chapter, i) => [chapter, i + 1]));
  stdout.write(`${incomplete.length === 1 ? "This sentence is" : `These ${incomplete.length} sentences are`} not fully translated:\n`);
  for (const { chapter, text, missing } of incomplete) {
    stdout.write(`\n  Chapter ${numberOf.get(chapter)}  ${printable(clipped(text, SHOWN.text))}\n    ${missing ? `no meaning for ${printable(clipped(missing.map((word) => `"${word}"`).join(", "), SHOWN.text))}` : "no translation"}\n`);
  }
  stdout.write("\n");
}

/** How many words the reader cannot follow, and the sentences where that is because the aligner failed. */
function reportAlignment(chapters: AlignedChapter[], numbers: number[], stdout: Terminal["stdout"]): void {
  const total = (value: (chapter: AlignedChapter) => number) => chapters.reduce((sum, chapter) => sum + value(chapter), 0);
  const count = (n: number) => n.toLocaleString("en");
  const [words, unplaced, ms] = [total((chapter) => chapter.words), total((chapter) => chapter.unplaced), total((chapter) => chapter.ms ?? 0)];
  const found = unplaced ? `${count(unplaced)} of ${count(words)} words ${unplaced === 1 ? "has" : "have"} no place in the audio.` : "Every word was placed in the audio.";
  stdout.write(`\n${found}${ms ? ` Aligning took ${clock(ms)}.` : ""}\n`);
  const failed = chapters.flatMap((chapter, i) => chapter.failed.map((text) => ({ number: numbers[i], text })));
  if (!failed.length) return;
  stdout.write(`The aligner could not work with ${failed.length === 1 ? "this sentence" : `these ${failed.length} sentences`}:\n`);
  for (const { number, text } of failed) stdout.write(`\n  Chapter ${number}  ${printable(clipped(text, SHOWN.text))}\n`);
}

/** Gathers what checking found, to say at the end which passages a person should listen to, and where they are. */
function checkList() {
  let [passages, redone, checkMs, seconds] = [0, 0, 0, 0];
  let chapter: { at: number; told: Told }[] = [];
  const toListen: { number: number; at: number; told: Told }[] = [];
  return {
    passage(told: Told) {
      passages++;
      if (told.takes > 1) redone++;
      checkMs += told.checkMs;
      if (told.differences.length) chapter.push({ at: seconds, told });
      seconds += told.seconds;
    },
    /** The passages told since the last one were of this chapter. */
    chapter(number: number) {
      toListen.push(...chapter.map((one) => ({ number, ...one })));
      [chapter, seconds] = [[], 0];
    },
    report(stdout: Terminal["stdout"]) {
      const share = ((100 * redone) / Math.max(passages, 1)).toLocaleString("en", { maximumFractionDigits: 1 });
      const took = checkMs ? ` Listening and saying again took ${clock(checkMs)}.` : "";
      stdout.write(`\n${redone} of ${passages} passages ${redone === 1 ? "was" : "were"} said again (${share}%).${took}\n`);
      if (!toListen.length) return void stdout.write("Every passage was heard as it is written.\n");
      stdout.write(`Listen to ${toListen.length === 1 ? "this passage, which was" : `these ${toListen.length} passages, which were`} still not heard as written:\n`);
      for (const { number, at, told } of toListen) {
        const found = told.differences.slice(0, SHOWN.differences).map((one) => {
          const [written, heard] = [clipped(one.written, SHOWN.words), clipped(one.heard, SHOWN.words)];
          return !heard ? `"${written}" not heard` : !written ? `"${heard}" added` : `"${written}" heard as "${heard}"`;
        });
        const more = told.differences.length - found.length;
        if (more) found.push(`and ${more} more`);
        // Rounded down, so that going there never misses how it starts.
        stdout.write(`\n  Chapter ${number} at ${clock(Math.floor(at) * 1000)}  ${printable(clipped(told.text, SHOWN.text))}\n    ${printable(found.join(", "))}\n`);
      }
    },
  };
}

/** A Book should sound the same from one chapter to the next, so a change of Narrator is said. */
function warnAboutOthers({ narrator, chapters }: BookNarration, narrated: Section[], now: Section[], stdout: Terminal["stdout"]): void {
  const made = new Set(now.map(({ start }) => start));
  const numberOf = new Map(narrated.map(({ start }, i) => [start, i + 1]));
  const others = new Map<string, number[]>();
  for (const chapter of chapters) {
    const number = numberOf.get(chapter.start);
    if (chapter.narrator === narrator || made.has(chapter.start) || !number) continue;
    const list = others.get(chapter.narrator);
    if (list) list.push(number);
    else others.set(chapter.narrator, [number]);
  }
  for (const [other, numbers] of others) {
    const list = numbers.sort((a, b) => a - b);
    stdout.write(`Warning: ${list.length === 1 ? "chapter" : "chapters"} ${asRanges(list)} of this book ${list.length === 1 ? "was" : "were"} generated with ${other}, not with ${narrator}.\n`);
  }
}

export function languageOf(content: BookContent, asked: string | undefined): string {
  const language = asked ?? languageTag(content.language);
  if (!language) throw new Refusal("The book does not say what language it is in, or not in a way that awen understands. Say it with --language, such as --language en.");
  return language;
}

/** The sections that the person chose to narrate, which are the chapters. */
export async function chosenBefore({ fingerprint, sections }: Book, progress: Progress, path: string): Promise<Section[]> {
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
