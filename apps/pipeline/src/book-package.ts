import { rmSync } from "node:fs";
import { open, rename, stat, type FileHandle } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { ZipFile } from "yazl";
import type { Book, Section } from "./book.ts";
import { cleaningUp } from "./cleanup.ts";
import { toNarrate } from "./narration.ts";
import { Refusal, type Encode, type Image, type ContextualTranslation, type Narration, type Range } from "./ports.ts";

/** Goes up only when a reader made for the one before would get something wrong. See `docs/spec/book-package.md`. */
const FORMAT_VERSION = 1;

export type PackageDetails = {
  /** BCP 47. */
  language: string;
  translationLanguage: string;
  cover: Image | undefined;
  binding: string | undefined;
};

type Job = {
  book: Book;
  /** Every chapter of the Book. */
  allChapters: Section[];
  /** The ones that go in the package. */
  chapters: Section[];
  details: PackageDetails;
  narration: Narration;
  /** Of the sentence at a position. Undefined when it was not translated. */
  translationOf?: (at: number) => ContextualTranslation | undefined;
  encode: Encode;
  onChapter(chapter: Section, durationMs: number): void;
};

/** Narrates chapters and writes them as a Book Package. The file only appears, or is replaced, once it is complete. */
export async function writePackage(path: string, job: Job): Promise<void> {
  // Opened first: a place that cannot be written is found out before doing the work, and leaves nothing to clean up.
  const { draft, file } = await openBeside(path, "tmp");
  await cleaningUp(
    () => rmSync(draft, { force: true }),
    async () => {
      await writeDraft(file, job);
      await rename(draft, path);
    },
  );
}

/** Rejects as `writePackage` does when the file cannot be written there, for what comes before it. Leaves nothing behind. */
export async function checkDestination(path: string): Promise<void> {
  const { draft, file } = await openBeside(path, "try");
  await cleaningUp(() => rmSync(draft, { force: true }), () => file.close());
}

/** Opens a file next to where the package goes, which is what writing it needs. */
async function openBeside(path: string, extension: string): Promise<{ draft: string; file: FileHandle }> {
  // Only the last step would fail, once everything is done.
  const existing = await stat(path).catch(() => undefined);
  if (existing?.isDirectory()) throw new Refusal(`${path} is a folder, so the package cannot be written there.`);
  const draft = `${path}.${process.pid}.${extension}`;
  return { draft, file: await open(draft, "w") };
}

async function writeDraft(handle: FileHandle, { book, allChapters, chapters, details, narration, translationOf, encode, onChapter }: Job): Promise<void> {
  const file = handle.createWriteStream({ flush: true });
  const zip = new ZipFile();
  const written = pipeline(zip.outputStream, file);
  // Awaited at the end. A disk that fills up earlier is noticed before the next chapter.
  let failure: { error: unknown } | undefined;
  written.catch((error: unknown) => (failure = { error }));
  try {
    const { language, translationLanguage, cover, binding } = details;
    const coverPath = cover && `cover.${cover.type}`;
    if (cover) zip.addBuffer(cover.data, coverPath!, { compress: false });

    const packed = new Map<Section, { text: string; audio: string; durationMs: number }>();
    for (const chapter of chapters) {
      if (failure) throw failure.error;
      const { text, audio, durationMs } = await narrateChapter(chapter, narration, translationOf, encode);
      const paths = { text: `chapters/${chapter.start}.json`, audio: `chapters/${chapter.start}.opus` };
      zip.addBuffer(json(text), paths.text);
      // Not compressed again, so that a reader can play it from any place inside the package.
      zip.addBuffer(audio, paths.audio, { compress: false });
      packed.set(chapter, { ...paths, durationMs });
      onChapter(chapter, durationMs);
    }

    const { fingerprint, title, authors, sections } = book;
    const index = {
      version: FORMAT_VERSION,
      book: { fingerprint, title, authors, language, cover: coverPath, binding },
      translationLanguage,
      contents: sections.map((section) => ({
        title: section.title,
        start: section.start,
        end: section.end,
        words: section.words,
        narrated: allChapters.includes(section),
        chapter: packed.get(section),
      })),
    };
    zip.addBuffer(json(index), "awen.json");
    zip.end();
    await written;
  } catch (error) {
    file.destroy();
    await written.catch(() => {});
    throw error;
  }
}

const json = (value: unknown): Buffer => Buffer.from(`${JSON.stringify(value)}\n`);

async function narrateChapter({ blocks }: Section, narration: Narration, translationOf: Job["translationOf"], encode: Encode) {
  const sentences = toNarrate(blocks);
  const inMs = (samples: number): number => Math.round((samples / narration.sampleRate) * 1000);
  const timed: object[] = [];
  let said = 0;
  async function* samples() {
    for await (const passage of narration.narrate(sentences)) {
      const { at, text, words } = sentences[timed.length]!;
      const timesOf = ({ from, to }: Range) => ({ startMs: inMs(said + from), endMs: inMs(said + to) });
      timed.push({ at, text, ...timesOf(passage.spoken), words: words.map((word, i) => ({ ...word, ...(passage.words[i] && timesOf(passage.words[i])) })), ...translationOf?.(at) });
      said += passage.samples.length;
      yield passage.samples;
    }
  }
  const audio = await encode(samples(), narration.sampleRate);
  if (timed.length !== sentences.length) throw new Error(`${timed.length} of ${sentences.length} sentences were narrated`);
  let packed = 0;
  const text = { blocks: blocks.map(({ length }) => ({ type: "text", sentences: timed.slice(packed, (packed += length)) })) };
  return { text, audio, durationMs: inMs(said) };
}
