import { access, mkdir, readFile, rename, rm, stat, statfs, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { DECODERS, Refusal, UnreadableChoice, type BookNarration, type Choice, type FinishedChapter, type Progress, type SavedTranslation, type Speed, type WordTimes } from "./ports.ts";
import { readWav, wav } from "./wav.ts";

const CHOICE_VERSION = 1;
const NARRATION_VERSION = 1;

export function dataFolder(env: Record<string, string | undefined>): string {
  if (env.AWEN_DATA_DIR) return resolve(env.AWEN_DATA_DIR);
  const base = env.XDG_DATA_HOME;
  return join(base && isAbsolute(base) ? base : join(env.HOME || homedir(), ".local", "share"), "awen");
}

/** Keeps each Book in its own folder, named after its fingerprint. */
export function progressIn(folder: string): Progress {
  const pathOf = (fingerprint: string, file: string) => join(folder, "books", fingerprint, file);
  const passageOf = (fingerprint: string, key: string) => pathOf(fingerprint, join("passages", `${key}.wav`));
  /** Undefined when nothing was saved. A decision that cannot be read is never replaced. */
  async function loadDecision<Decision>(path: string, parse: (text: string) => Decision | undefined): Promise<Decision | undefined> {
    const content = await readIfThere(path);
    if (content === undefined) return undefined;
    const decision = parse(content.toString("utf8"));
    if (decision === undefined) throw new UnreadableChoice(path);
    return decision;
  }
  const heardOf = (fingerprint: string, key: string, transcriber: string) => pathOf(fingerprint, join("passages", `${key}.${transcriber.replace(/\W+/g, "-")}.txt`));
  const translationOf = (fingerprint: string, key: string) => pathOf(fingerprint, join("translations", `${key}.json`));
  const wordTimesOf = (fingerprint: string, key: string) => pathOf(fingerprint, join("words", `${key}.json`));
  const chapterOf = (fingerprint: string, key: string, file: string) => pathOf(fingerprint, join("chapters", key, file));
  const speeds = join(folder, "speeds.json");
  return {
    saveBook: (book) => saveJson(pathOf(book.fingerprint, "book.json"), book),
    saveChoice: (fingerprint, sections) => saveJson(pathOf(fingerprint, "choice.json"), { version: CHOICE_VERSION, sections }),
    loadChoice: (fingerprint) => loadDecision(pathOf(fingerprint, "choice.json"), parseChoice),
    saveNarration: (fingerprint, narration) => saveJson(pathOf(fingerprint, "narration.json"), { version: NARRATION_VERSION, ...narration }),
    loadNarration: (fingerprint) => loadDecision(pathOf(fingerprint, "narration.json"), parseNarration),
    async loadPassage(fingerprint, key) {
      const content = await readIfThere(passageOf(fingerprint, key));
      return content && readWav(content)?.samples;
    },
    savePassage: (fingerprint, key, samples, sampleRate) => saveFile(passageOf(fingerprint, key), wav(samples, sampleRate)),
    loadHeard: async (fingerprint, key, transcriber) => (await readIfThere(heardOf(fingerprint, key, transcriber)))?.toString("utf8"),
    saveHeard: (fingerprint, key, transcriber, text) => saveFile(heardOf(fingerprint, key, transcriber), text),
    async loadWordTimes(fingerprint, key) {
      const content = await readIfThere(wordTimesOf(fingerprint, key));
      return content && parseWordTimes(content.toString("utf8"));
    },
    saveWordTimes: (fingerprint, key, times) => saveJson(wordTimesOf(fingerprint, key), times.map((time) => time ?? null)),
    async loadTranslation(fingerprint, key) {
      // One that cannot be read is asked for again.
      return parsed<SavedTranslation>(await readIfThere(translationOf(fingerprint, key)));
    },
    saveTranslation: (fingerprint, key, translation) => saveJson(translationOf(fingerprint, key), translation),
    async loadChapter(fingerprint, key) {
      const saved = parsed<SavedChapter>(await readIfThere(chapterOf(fingerprint, key, "chapter.json")));
      if (!saved) return undefined;
      const files = saved.files.map(({ path, bytes }) => ({ path, bytes, place: chapterOf(fingerprint, key, path) }));
      for (const { place, bytes } of files) if ((await stat(place).catch(() => undefined))?.size !== bytes) return undefined;
      return { ...saved, files: files.map(({ path, place }) => ({ path, read: () => readFile(place) })) };
    },
    async saveChapter(fingerprint, key, chapter) {
      const files: SavedChapter["files"] = [];
      for (const { path, read } of chapter.files) {
        const content = await read();
        await saveFile(chapterOf(fingerprint, key, path), content);
        files.push({ path, bytes: content.length });
      }
      // Last, because it is what says that the chapter is finished.
      await saveJson(chapterOf(fingerprint, key, "chapter.json"), { ...chapter, files } satisfies SavedChapter);
    },
    loadSpeeds: async () => parsed<Record<string, Speed>>(await readIfThere(speeds)) ?? {},
    saveSpeeds: (value) => saveJson(speeds, value),
    checkSpace: (bytes) => checkSpace(folder, bytes),
  };
}

type SavedChapter = Omit<FinishedChapter, "files"> & { files: { path: string; bytes: number }[] };

/** Undefined when it cannot be read, for what can be worked out again. */
function parsed<Value>(content: Buffer | undefined): Value | undefined {
  try {
    return content && (JSON.parse(content.toString("utf8")) as Value);
  } catch {
    return undefined;
  }
}

/** Rejects when a folder has no room for that many bytes. */
export async function checkSpace(folder: string, bytes: number): Promise<void> {
  const { bavail, bsize } = await statfs(folder);
  const inGb = (amount: number) => (amount / 1e9).toLocaleString("en", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  if (bavail * bsize < bytes) throw new Refusal(`This needs about ${inGb(bytes)} GB in ${folder}, and only ${inGb(bavail * bsize)} GB are free.`);
}

/** Whether every one of some files is there. */
export const allThere = (files: string[]): Promise<boolean> => Promise.all(files.map((file) => access(file))).then(() => true, () => false);

async function readIfThere(path: string): Promise<Buffer | undefined> {
  try {
    return await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function parseNarration(text: string): BookNarration | undefined {
  try {
    const { version, narrator, decoder, chapters } = JSON.parse(text);
    const valid = (one: BookNarration["chapters"][number] | BookNarration) => typeof one.narrator === "string" && DECODERS.includes(one.decoder);
    const all = version === NARRATION_VERSION && valid({ narrator, decoder, chapters }) && chapters.every(valid);
    return all ? { narrator, decoder, chapters } : undefined;
  } catch {
    return undefined;
  }
}

function parseChoice(text: string): Choice | undefined {
  try {
    const { version, sections } = JSON.parse(text);
    const valid = (section: Choice[number]) => Number.isInteger(section.start) && Number.isInteger(section.end) && typeof section.narrate === "boolean";
    return version === CHOICE_VERSION && sections.every(valid) ? sections : undefined;
  } catch {
    return undefined;
  }
}

/** Undefined when it cannot be read, and then they are looked for again. */
function parseWordTimes(text: string): WordTimes | undefined {
  try {
    const times = JSON.parse(text) as (NonNullable<WordTimes[number]> | null)[];
    return times.every((time) => time === null || (Number.isFinite(time.start) && Number.isFinite(time.end))) ? times.map((time) => time ?? undefined) : undefined;
  } catch {
    return undefined;
  }
}

const saveJson = (path: string, value: unknown): Promise<void> => saveFile(path, `${JSON.stringify(value)}\n`);

/** Replaces the file in one step, so an interrupted save never leaves half of it. */
export async function saveFile(path: string, content: string | Buffer): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const draft = `${path}.${process.pid}.tmp`;
  try {
    await writeFile(draft, content, { flush: true });
    await rename(draft, path);
  } catch (error) {
    await rm(draft, { force: true });
    throw error;
  }
}
