import { stat } from "node:fs/promises";
import { basename, dirname, extname, resolve } from "node:path";
import type { Writable } from "node:stream";
import { checkDestination, writePackage } from "./book-package.ts";
import { countWords, toBook, visibleCharacters, type Book, type Section } from "./book.ts";
import { asRanges, numbersIn, type Chapters } from "./chapter-numbers.ts";
import { chapterMaker } from "./chapter-maker.ts";
import { savedAnswer } from "./choice.ts";
import { CANCELLED, choose, type Terminal } from "./choose.ts";
import { cleaningUp } from "./cleanup.ts";
import { ROOM, stopwatch, USUAL, type Work } from "./estimate.ts";
import { formulaFinder, spokenForms } from "./formulas.ts";
import { expectImages, illustrating, prepareOnce, type Expected } from "./illustrations.ts";
import { checkPreparer } from "./images.ts";
import { languageTag } from "./language.ts";
import { heading, printable, rowsOf } from "./listing.ts";
import { checkEncoder } from "./opus.ts";
import { duration } from "./progress-line.ts";
import { clock, report, type Failure } from "./report.ts";
import { commandToReview } from "./review.ts";
import { namesIn } from "./spoken-words.ts";
import { translating } from "./translation.ts";
import type { Spoken } from "./spoken-form.ts";
import { nowhereToSave, Refusal, UnusableImage, type Aligner, type BookContent, type BookNarration, type BookReader, type Decoder, type Encode, type FinishedChapter, type Translator, type NarrationModel, type PrepareImage, type Progress, type Transcriber } from "./ports.ts";

export type GenerateOptions = {
  translationLanguage: string;
  language: string | undefined;
  chapters: Chapters | undefined;
  output: string | undefined;
  binding: string | undefined;
  /** For the chapters of this run. By default, the one chosen for the Book. */
  decoder: Decoder | undefined;
};

type Tools = { reader: BookReader; progress: Progress; model: NarrationModel; transcriber: Transcriber; aligner: Aligner; translator: Translator; encode: Encode; prepare: PrepareImage };
type Io = Terminal & { stderr: Writable };

/**
 * Translates and narrates chapters of an inspected book into a Book Package, which has each one as soon as it is done. Without
 * a terminal or numbers, it only lists them. What belongs to one chapter fails only that one, since nobody may be watching.
 */
export async function generate(path: string, options: GenerateOptions, { reader, progress, model, transcriber, aligner, translator, encode, prepare }: Tools, terminal: Io): Promise<number> {
  const { stdout, stderr } = terminal;
  const content = await reader.read(path);
  const book = toBook(content);
  const narrated = await chosenBefore(book, progress, path);
  const language = languageOf(content, options.language);

  const numbers = await chaptersAsked(book, narrated, options.chapters, { question: "Which chapters should be generated?", enter: "generate", command: "generate" }, terminal);
  if (numbers === "cancelled") {
    stdout.write("Nothing was generated.\n");
    return CANCELLED;
  }
  if (numbers === "listed") return 0;

  const chosen = await progress.loadNarration(book.fingerprint);
  if (!chosen) throw new Refusal(`Choose the Narrator first, with: awen narrator ${quoted(path)}`);
  const { narrator } = chosen;
  if (!model.voices.some(({ name }) => name === narrator)) throw new Refusal(`The Narrator of this book is ${narrator}, and there is no such voice. Choose another with: awen narrator ${quoted(path)}`);
  const decoder = options.decoder ?? chosen.decoder;
  await model.check(language, decoder);
  await transcriber.check();
  await aligner.check();
  await checkEncoder(encode, model.sampleRate);

  const output = resolve(options.output ?? defaultName(path, numbers, narrated.length));
  // Before asking the language model, which uses up a limit, and the narration, which takes hours.
  await checkDestination(output);
  const cover = await content.cover();
  const asked = numbers.map((number) => narrated[number - 1]!);
  const numbered = new Map(narrated.map((chapter, i) => [chapter, i + 1]));
  const numberOf = (chapter: Section) => numbered.get(chapter)!;

  const { waiting, spoken, decisionOf } = await readingFormulas(asked, { fingerprint: book.fingerprint, image: content.image, prepare, progress });
  const watch = await stopwatch(progress);
  // From the whole Book, so that which chapters are generated changes nothing.
  const names = namesIn(book.sections.flatMap(({ blocks }) => blocks.flat().map(({ text }) => text)));
  const maker = chapterMaker({ model, transcriber, aligner, encode, progress, watch }, { fingerprint: book.fingerprint, voice: narrator, decoder }, { names, spoken }, stdout);
  /** Made by this run or by an earlier one. */
  const finished = new Map<Section, FinishedChapter>();
  for (const chapter of asked) {
    // One that waits has no readings here, so this finds what was made of it before its formulas were read.
    const saved = await maker.saved(chapter);
    if (saved) finished.set(chapter, saved);
  }
  const waitingOnes = { chapters: waiting, command: commandToReview(path, [...waiting].map(numberOf), narrated.length, options.language) };
  const chapters = asked.filter((chapter) => !waiting.has(chapter) || finished.has(chapter));
  // What the aligner could not work with is tried again in each run.
  const toNarrate = new Set(chapters.filter((chapter) => !waiting.has(chapter)).filter((chapter) => !finished.has(chapter) || finished.get(chapter)!.findings.unaligned.length));
  const clearLine = () => {
    if (stdout.isTTY) stdout.write("\r\x1b[K");
  };
  const translation = await translating({
    book,
    chapters,
    language,
    translationLanguage: options.translationLanguage,
    translator,
    progress,
    onProgress(done, of) {
      if (stdout.isTTY) stdout.write(`\r\x1b[K  ${done} of ${of} sentences translated${done === of ? "\n" : ""}`);
      else if (done === of || done % 25 === 0) stdout.write(`  ${done} of ${of} sentences translated\n`);
    },
  });

  const { toSay, work } = await maker.expect([...toNarrate], finished);
  if (translation.left.length) await cleaningUp(() => translator.close(), () => translator.check());
  const expected = await expectImages({ book, chapters, image: content.image, progress, decisionOf });
  const words = chapters.reduce((sum, chapter) => sum + chapter.words, 0);
  // Before preparing any image, with what is known by then.
  const checkRoom = (images: Expected["room"]) => progress.checkSpace(toSay * ROOM.passages + images.toKeep, { folder: dirname(output), bytes: words * ROOM.packages + images.inPackage });
  await checkRoom(expected.room);
  if (expected.types.size) await checkPreparer(prepare, expected.types);
  const illustrated = await illustrating({
    book,
    chapters,
    image: content.image,
    prepare,
    progress,
    decisionOf,
    onProgress(done, of) {
      if (stdout.isTTY) stdout.write(`\r\x1b[K${done < of ? `  ${done} of ${of} images prepared` : ""}`);
    },
  });
  const asking: Work = { by: translator.id, usual: USUAL.translating };
  // Again, now that what they take is known, and those to keep are kept.
  await checkRoom({ toKeep: 0, inPackage: illustrated.bytes });

  if (!cover) stdout.write("The book has no cover that can be used, so the package has none.\n");
  warnAboutOthers(chosen, narrated, chapters, stdout);
  if (waiting.size) {
    const list = asRanges([...waiting].map(numberOf));
    stdout.write(`Warning: ${waiting.size === 1 ? `chapter ${list} has formulas, and is` : `chapters ${list} have formulas, and are`} not narrated until you check how they are read, with:\n  ${printable(waitingOnes.command)}\n`);
  }
  stdout.write(`Generating ${chapters.length} of ${narrated.length} chapters, read by ${narrator}${decoder === "full" ? " with the full decoder" : ""}.\n`);
  if (finished.size) stdout.write(`${finished.size} of them ${finished.size === 1 ? "was" : "were"} already narrated.\n`);
  const time = watch.estimate([...work, [asking, translation.left.reduce((sum, { text }) => sum + countWords(text), 0)]]);
  if (time) stdout.write(`This will take about ${duration(time)}.\n`);
  if (toNarrate.size || translation.left.length) stdout.write(`Each chapter can be read as soon as it is done, from ${printable(output)}\n`);
  if (translation.left.length) stdout.write(`${translator.notice}\nTranslating ${translation.left.length} ${translation.left.length === 1 ? "sentence" : "sentences"}.\n`);

  /** Asks for what is left of a chapter, and says whether it asked anything. */
  async function translate(chapter: Section): Promise<boolean> {
    const { requests: before } = translation;
    const start = performance.now();
    const { words, failure } = await translation.chapter(chapter);
    await watch.took(asking, { ms: performance.now() - start, words });
    if (failure) {
      clearLine();
      const reason = reasonOf(failure.error, stderr);
      if (failure.final) translationStopped = reason;
      else untranslated.push({ chapter, reason });
      stderr.write(`${failure.final ? "Translating stopped, and the rest goes on without it" : `Chapter ${numberOf(chapter)} was not fully translated`}: ${reason}\n`);
    }
    return translation.requests > before;
  }

  const failures: Failure[] = [];
  /** The chapters whose translating was cut short, while that of the next ones went on. */
  const untranslated: Failure[] = [];
  let translationStopped: string | undefined;
  /** What the package has, once this run has written it. */
  let packaged: { chapters: ReadonlySet<Section>; size: number } | undefined;
  // All of it again each time, which takes seconds after a chapter that took an hour, and leaves a single file.
  const deliver = async () => {
    await recordChapters([...finished.keys()], { narrator, decoder }, chosen, book.fingerprint, progress);
    await writePackage(output, {
      book,
      allChapters: narrated,
      chapters: finished,
      details: { language, translationLanguage: options.translationLanguage, cover, binding: options.binding },
      translationOf: translation.translationOf,
      illustrationsOf: illustrated.of,
    });
    packaged = { chapters: new Set(finished.keys()), size: (await stat(output)).size };
  };

  let ended: { error: unknown } | undefined;
  await cleaningUp(
    () => {
      translator.close();
      maker.close();
      // What comes next may be an error, which would follow the progress on its line.
      clearLine();
    },
    async () => {
      // An older package waits for the first chapter of this run. Without one, what there is can be read already.
      if (finished.size && !(await stat(output).catch(() => undefined))) await deliver();
      for (const chapter of chapters) {
        let changed = false;
        let failed = false;
        try {
          changed = await translate(chapter);
          if (toNarrate.has(chapter)) {
            finished.set(chapter, await maker.make(chapter));
            changed = true;
          }
        } catch (error) {
          // Without room to save anything, no other chapter would do better. Writing the package is not asked here: it always ends the run.
          if (nowhereToSave(error)) throw error;
          clearLine();
          const reason = reasonOf(error, stderr);
          failures.push({ chapter, reason });
          stderr.write(`Chapter ${numberOf(chapter)} failed: ${reason}\n`);
          failed = true;
        }
        if (changed && finished.has(chapter)) await deliver();
        clearLine();
        if (!failed) stdout.write(`${`${numberOf(chapter)}`.padStart(4)}  ${printable(chapter.title)}, ${clock(finished.get(chapter)!.durationMs)}\n`);
      }
      // Everything may have been done by earlier runs.
      if (finished.size && !packaged) await deliver();
    },
  ).catch((error: unknown) => (ended = { error }));

  const left = report(
    {
      output: packaged && { path: output, ...packaged },
      asked,
      numberOf,
      made: finished,
      failures,
      waiting: waitingOnes,
      translation: translation.report(),
      untranslated,
      translationStopped,
      leftOut: illustrated.leftOut,
      took: maker.took,
      command: commandFor(path, numbers, narrated.length, options),
    },
    stdout,
  );
  if (ended) throw ended.error;
  return left ? 1 : 0;
}

/** What the person decided about the formulas of some chapters: how their sentences are said, and which chapters still wait for it. */
async function readingFormulas(chapters: Section[], { fingerprint, image, prepare, progress }: { fingerprint: string; image: BookContent["image"]; prepare: PrepareImage; progress: Progress }) {
  const decisions = await progress.loadFormulas(fingerprint);
  const finder = formulaFinder(image);
  const waiting = new Set<Section>();
  const spoken = new Map<number, Spoken>();
  for (const chapter of chapters) {
    const formulas = await finder.formulasIn(chapter);
    for (const { key, source } of formulas) {
      if (decisions[key] || waiting.has(chapter)) continue;
      // One that is blank or damaged is not shown, so nobody is asked about it.
      if (source === undefined || !((await prepareOnce(fingerprint, source, true, { image, prepare, progress })) instanceof UnusableImage)) waiting.add(chapter);
    }
    if (!waiting.has(chapter)) for (const [at, said] of spokenForms(chapter, formulas, decisions)) spoken.set(at, said);
  }
  const decisionOf = async (source: string) => {
    const key = await finder.keyOf(source);
    return key === undefined ? undefined : decisions[key];
  };
  return { waiting, spoken, decisionOf };
}

/** What went wrong, as a person can read it. Something that nobody expected leaves its trace too. */
function reasonOf(error: unknown, stderr: Writable): string {
  if (error instanceof Refusal) return printable(error.message);
  const { message, stack } = error instanceof Error ? error : new Error(String(error));
  if (error instanceof Error && "syscall" in error) return printable(message);
  stderr.write(`${stack}\n`);
  return `something unexpected happened: ${printable(message)}`;
}

/** Keeps who read each chapter. What was saved is read again: hours may have passed, and another Narrator may have been chosen meanwhile. */
async function recordChapters(made: Section[], how: { narrator: string; decoder: Decoder }, before: BookNarration, fingerprint: string, progress: Progress): Promise<void> {
  const latest = (await progress.loadNarration(fingerprint)) ?? before;
  const starts = new Set(made.map(({ start }) => start));
  await progress.saveNarration(fingerprint, { ...latest, chapters: [...latest.chapters.filter(({ start }) => !starts.has(start)), ...[...starts].map((start) => ({ start, ...how }))] });
}

/** The same that was asked for, with the chapters that were chosen, so that it writes the same package. */
function commandFor(path: string, numbers: number[], count: number, { translationLanguage, language, output, binding, decoder }: GenerateOptions): string {
  const values = { "translate-to": translationLanguage, chapters: numbers.length === count ? "all" : asRanges(numbers), output, language, binding, decoder };
  return ["awen generate", quoted(path), ...Object.entries(values).flatMap(([name, value]) => (value === undefined ? [] : [`--${name}`, quoted(value)]))].join(" ");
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

/** The numbers of the chapters that were asked for, or chosen in the terminal. Without one, they are only listed. */
export async function chaptersAsked(
  book: Book,
  narrated: Section[],
  asked: Chapters | undefined,
  { question, enter, command }: { question: string; enter: string; command: string },
  terminal: Terminal,
): Promise<number[] | "listed" | "cancelled"> {
  const { stdin, stdout } = terminal;
  if (asked) return numbersIn(asked, narrated.length);
  const rows = rowsOf(narrated, (stdout.columns ?? 140) - 6).map((row, i) => `${`${i + 1}`.padStart(4)}  ${row}`);
  stdout.write(`${heading(book)}\n\n`);
  if (!stdin.isTTY || !stdout.isTTY) {
    stdout.write(`${rows.join("\n")}\n\nSay which chapters to ${command}, such as --chapters 1 or --chapters 1,3-5, or --chapters all.\n`);
    return "listed";
  }
  const answer = await choose(rows.map((row) => ({ row, chosen: false, disabled: false })), { question, enter, one: "chapter" }, terminal);
  return answer ? answer.flatMap((chosen, i) => (chosen ? [i + 1] : [])) : "cancelled";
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
export const quoted = (path: string): string => (/^[\w@%+=:,./-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`);

/** Named after the EPUB and the chapters. Most systems take up to 255 bytes, and the draft needs some. */
function defaultName(path: string, numbers: number[], count: number): string {
  const list = asRanges(numbers);
  const chapters = numbers.length === count ? "" : list.length <= 40 ? ` ${list}` : ` ${numbers.length} chapters`;
  let bytes = 0;
  const book = visibleCharacters(basename(path, extname(path))).filter((character) => (bytes += Buffer.byteLength(character)) <= 180);
  return `${book.join("")}${chapters}.awen`;
}
