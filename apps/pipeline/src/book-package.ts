import { rmSync } from "node:fs";
import { open, rename, stat, type FileHandle } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { ZipFile } from "yazl";
import type { Book, Section } from "./book.ts";
import { cleaningUp } from "./cleanup.ts";
import type { ChapterIllustrations } from "./illustrations.ts";
import { Refusal, type Image, type ContextualTranslation, type NarratedChapter } from "./ports.ts";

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
  chapters: ReadonlyMap<Section, NarratedChapter>;
  details: PackageDetails;
  /** Of the sentence at a position. Undefined when it was not translated. */
  translationOf?: (at: number) => ContextualTranslation | undefined;
  /** What a chapter shows and does not say. Added here, like the translations, and not when it is narrated: a finished chapter is known by its text, and what it shows can change while that does not. */
  illustrationsOf?: (chapter: Section) => ChapterIllustrations | undefined;
};

/** Writes chapters as a Book Package. The file only appears, or is replaced, once it is complete. */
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

async function writeDraft(handle: FileHandle, { book, allChapters, chapters, details, translationOf, illustrationsOf }: Job): Promise<void> {
  const file = handle.createWriteStream({ flush: true });
  const zip = new ZipFile();
  const written = pipeline(zip.outputStream, file);
  // Awaited at the end. A disk that fills up earlier is noticed before the next file.
  let failure: { error: unknown } | undefined;
  written.catch((error: unknown) => (failure = { error }));
  try {
    const { language, translationLanguage, cover, binding } = details;
    const coverPath = cover && `cover.${cover.type}`;
    if (cover) zip.addBuffer(cover.data, coverPath!, { compress: false });

    const packed = new Map<Section, { text: string; audio: string; durationMs: number }>();
    for (const section of allChapters) {
      const chapter = chapters.get(section);
      if (!chapter) continue;
      const text = `chapters/${section.start}.json`;
      const illustrations = illustrationsOf?.(section);
      zip.addBuffer(json({ blocks: withIllustrations(withTranslations(chapter.blocks, translationOf), illustrations) }), text);
      for (const { path, read } of [...chapter.files, ...(illustrations?.files ?? [])]) {
        if (failure) throw failure.error;
        // Not compressed again, so that a reader can play the audio from any place inside the package. Images are compressed already.
        zip.addBuffer(await read(), path, { compress: false });
      }
      packed.set(section, { text, audio: chapter.audio, durationMs: chapter.durationMs });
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

const withTranslations = (blocks: NarratedChapter["blocks"], translationOf: Job["translationOf"]) =>
  blocks.map((block) => ({ ...block, sentences: block.sentences.map((sentence) => ({ ...sentence, ...translationOf?.(sentence.at) })) }));

function withIllustrations(blocks: NarratedChapter["blocks"], illustrations: ChapterIllustrations | undefined): object[] {
  if (!illustrations) return blocks;
  const { sentences, between } = illustrations;
  let next = 0;
  const until = (index: number) => {
    const start = next;
    while (next < between.length && between[next]!.before <= index) next++;
    return between.slice(start, next).map(({ block }) => block);
  };
  return [
    ...blocks.flatMap((block, i) => [...until(i), { ...block, sentences: block.sentences.map((sentence) => ({ ...sentence, ...sentences.get(sentence.at) })) }]),
    ...until(blocks.length),
  ];
}
