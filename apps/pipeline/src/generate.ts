import { stat } from "node:fs/promises";
import { basename, dirname, extname, resolve } from "node:path";
import type { Writable } from "node:stream";
import { checkDestination, writePackage } from "./book-package.ts";
import { countWords, toBook, visibleCharacters, type Section } from "./book.ts";
import { asRanges, type Chapters } from "./chapter-numbers.ts";
import { chaptersAsked, chosenBefore, commandToReview, languageOf, quoted } from "./chapters.ts";
import { chapterMaker } from "./chapter-maker.ts";
import { CANCELLED, type Terminal } from "./choose.ts";
import { cleaningUp } from "./cleanup.ts";
import { ROOM, stopwatch, USUAL, type Work } from "./estimate.ts";
import { formulaFinder, spokenForms, type FoundFormula } from "./formulas.ts";
import { expectImages, illustrating, type Expected } from "./illustrations.ts";
import { checkPreparer } from "./images.ts";
import { printable } from "./listing.ts";
import { checkEncoder } from "./opus.ts";
import { duration } from "./progress-line.ts";
import { clock, report, type Failure } from "./report.ts";
import { namesIn } from "./spoken-words.ts";
import { translating } from "./translation.ts";
import type { Spoken } from "./spoken-form.ts";
import { nowhereToSave, Refusal, UnpreparedImage, UnusableImage, type Aligner, type BookContent, type BookNarration, type BookReader, type ChapterRecord, type Decoder, type Encode, type FinishedChapter, type FlattenImage, type Translator, type NarrationModel, type PrepareImage, type Progress, type Transcriber } from "./ports.ts";

export type GenerateOptions = {
  translationLanguage: string;
  language: string | undefined;
  chapters: Chapters | undefined;
  output: string | undefined;
  binding: string | undefined;
  /** For the chapters of this run. By default, the one chosen for the Book. */
  decoder: Decoder | undefined;
};

type Tools = { reader: BookReader; progress: Progress; model: NarrationModel; transcriber: Transcriber; aligner: Aligner; translator: Translator; encode: Encode; prepare: PrepareImage; flatten: FlattenImage };
type Io = Terminal & { stderr: Writable };

/**
 * Translates and narrates chapters of an inspected book into a Book Package, which has each one as soon as it is done. Without
 * a terminal or numbers, it only lists them. What belongs to one chapter fails only that one, since nobody may be watching.
 */
export async function generate(path: string, options: GenerateOptions, { reader, progress, model, transcriber, aligner, translator, encode, prepare, flatten }: Tools, terminal: Io): Promise<number> {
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

  const { waiting, withFormulas, spoken, decisionOf } = await readingFormulas(asked, { fingerprint: book.fingerprint, image: content.image, flatten, progress });
  const watch = await stopwatch(progress);
  // From the whole Book, so that which chapters are generated changes nothing.
  const names = namesIn(book.sections.flatMap(({ blocks }) => blocks.flat().map(({ text }) => text)));
  const maker = chapterMaker({ model, transcriber, aligner, encode, progress, watch }, { fingerprint: book.fingerprint, voice: narrator, decoder }, { names, spoken }, stdout);
  /** Made by this run or by an earlier one, as it is made now. */
  const finished = new Map<Section, FinishedChapter>();
  /** Made before its formulas were read, or when they were read otherwise. It stays in the package until there is a new one, so that a run never takes away what could be heard. */
  const older = new Map<Section, { made: FinishedChapter; record: ChapterRecord }>();
  const records = new Map(chosen.chapters.map((record) => [record.start, record]));
  for (const chapter of asked) {
    const saved = waiting.has(chapter) ? undefined : await maker.saved(chapter);
    if (saved) finished.set(chapter, saved);
    else if (withFormulas.has(chapter)) {
      const before = await maker.savedBefore(chapter, records.get(chapter.start));
      if (before) older.set(chapter, before);
    }
  }
  const madeOf = (chapter: Section) => finished.get(chapter) ?? older.get(chapter)?.made;
  /** Those of them that this run makes again. */
  const toReplace = () => [...older.keys()].filter((chapter) => !waiting.has(chapter));
  /** What there is to hear of each chapter. */
  const allMade = () => new Map(asked.flatMap((chapter): [Section, FinishedChapter][] => (madeOf(chapter) ? [[chapter, madeOf(chapter)!]] : [])));
  const waitingOnes = { chapters: waiting, command: commandToReview(path, [...waiting].map(numberOf), narrated.length, options.language) };
  const chapters = asked.filter((chapter) => !waiting.has(chapter) || older.has(chapter));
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
  warnAboutOthers(chosen, narrated, chapters.filter((chapter) => !waiting.has(chapter)), stdout);
  if (waiting.size) {
    const list = asRanges([...waiting].map(numberOf));
    stdout.write(`Warning: ${waiting.size === 1 ? `chapter ${list} has formulas, and is` : `chapters ${list} have formulas, and are`} not narrated until you check how they are read, with:\n  ${printable(waitingOnes.command)}\n`);
  }
  stdout.write(`Generating ${chapters.length} of ${narrated.length} chapters, read by ${narrator}${decoder === "full" ? " with the full decoder" : ""}.\n`);
  const replaced = toReplace();
  const done = finished.size + older.size - replaced.length;
  if (done) stdout.write(`${done} of them ${done === 1 ? "was" : "were"} already narrated.\n`);
  if (replaced.length) stdout.write(`The formulas of ${replaced.length === 1 ? "chapter" : "chapters"} ${asRanges(replaced.map(numberOf))} are read otherwise now. ${replaced.length === 1 ? "It stays as it was until it is made again" : "They stay as they were until they are made again"}.\n`);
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
    const all = allMade();
    const made = [...finished.keys()].map((chapter) => ({ start: chapter.start, narrator, decoder, key: maker.savedAs(chapter) }));
    await recordChapters(made, [...older.values()].map(({ record }) => record), chosen, book.fingerprint, progress);
    await writePackage(output, {
      book,
      allChapters: narrated,
      chapters: all,
      details: { language, translationLanguage: options.translationLanguage, cover, binding: options.binding },
      translationOf: translation.translationOf,
      illustrationsOf: illustrated.of,
    });
    packaged = { chapters: new Set(all.keys()), size: (await stat(output)).size };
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
      if (allMade().size && !(await stat(output).catch(() => undefined))) await deliver();
      for (const chapter of chapters) {
        let changed = false;
        let failed = false;
        try {
          changed = await translate(chapter);
          if (toNarrate.has(chapter)) {
            finished.set(chapter, await maker.make(chapter));
            older.delete(chapter);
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
        if (changed && madeOf(chapter)) await deliver();
        clearLine();
        if (!failed) stdout.write(`${`${numberOf(chapter)}`.padStart(4)}  ${printable(chapter.title)}, ${clock(madeOf(chapter)!.durationMs)}\n`);
      }
      // Everything may have been done by earlier runs.
      if (allMade().size && !packaged) await deliver();
    },
  ).catch((error: unknown) => (ended = { error }));

  const left = report(
    {
      output: packaged && { path: output, ...packaged },
      asked,
      numberOf,
      made: allMade(),
      replaced: new Set(toReplace()),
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
async function readingFormulas(chapters: Section[], { fingerprint, image, flatten, progress }: { fingerprint: string; image: BookContent["image"]; flatten: FlattenImage; progress: Progress }) {
  const decisions = await progress.loadFormulas(fingerprint);
  const finder = formulaFinder(image);
  const waiting = new Set<Section>();
  const withFormulas = new Set<Section>();
  const spoken = new Map<number, Spoken>();
  /** Those that `awen formulas` would not ask about, since they are blank or damaged and nobody sees them. */
  const unseen = new Map<string, boolean>();
  const isSeen = async ({ key, image }: FoundFormula) => {
    if (image && !unseen.has(key)) unseen.set(key, await flatten(image).then(() => false, unseenOrFailed));
    return !unseen.get(key);
  };
  for (const chapter of chapters) {
    const formulas = await finder.formulasIn(chapter);
    if (formulas.length) withFormulas.add(chapter);
    for (const formula of formulas) if (!waiting.has(chapter) && !decisions[formula.key] && (await isSeen(formula))) waiting.add(chapter);
    if (!waiting.has(chapter)) for (const [at, said] of spokenForms(chapter, formulas, decisions)) spoken.set(at, said);
  }
  const decisionOf = async (source: string) => {
    const key = await finder.keyOf(source);
    return key === undefined ? undefined : decisions[key];
  };
  return { waiting, withFormulas, spoken, decisionOf };
}

/** An image that could not be looked at may still be seen. */
function unseenOrFailed(error: unknown): boolean {
  if (error instanceof UnusableImage || error instanceof UnpreparedImage) return error instanceof UnusableImage;
  throw error;
}

/** What went wrong, as a person can read it. Something that nobody expected leaves its trace too. */
function reasonOf(error: unknown, stderr: Writable): string {
  if (error instanceof Refusal) return printable(error.message);
  const { message, stack } = error instanceof Error ? error : new Error(String(error));
  if (error instanceof Error && "syscall" in error) return printable(message);
  stderr.write(`${stack}\n`);
  return `something unexpected happened: ${printable(message)}`;
}

/** Keeps who read each chapter, and what it was saved as. Those made before this run only when nothing is kept about them. What was saved is read again: hours may have passed, and another Narrator may have been chosen meanwhile. */
async function recordChapters(made: ChapterRecord[], older: ChapterRecord[], before: BookNarration, fingerprint: string, progress: Progress): Promise<void> {
  const latest = (await progress.loadNarration(fingerprint)) ?? before;
  const chapters = new Map([...older, ...latest.chapters, ...made].map((record) => [record.start, record]));
  await progress.saveNarration(fingerprint, { ...latest, chapters: [...chapters.values()] });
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

/** Named after the EPUB and the chapters. Most systems take up to 255 bytes, and the draft needs some. */
function defaultName(path: string, numbers: number[], count: number): string {
  const list = asRanges(numbers);
  const chapters = numbers.length === count ? "" : list.length <= 40 ? ` ${list}` : ` ${numbers.length} chapters`;
  let bytes = 0;
  const book = visibleCharacters(basename(path, extname(path))).filter((character) => (bytes += Buffer.byteLength(character)) <= 180);
  return `${book.join("")}${chapters}.awen`;
}
