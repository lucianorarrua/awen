import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { UnreadableChoice, type Choice, type Progress } from "./ports.ts";

const CHOICE_VERSION = 1;

export function dataFolder(env: Record<string, string | undefined>): string {
  if (env.AWEN_DATA_DIR) return resolve(env.AWEN_DATA_DIR);
  const base = env.XDG_DATA_HOME;
  return join(base && isAbsolute(base) ? base : join(env.HOME || homedir(), ".local", "share"), "awen");
}

/** Keeps each Book in its own folder, named after its fingerprint. */
export function progressIn(folder: string): Progress {
  const pathOf = (fingerprint: string, file: string) => join(folder, "books", fingerprint, file);
  return {
    saveBook: (book) => saveJson(pathOf(book.fingerprint, "book.json"), book),
    saveChoice: (fingerprint, sections) => saveJson(pathOf(fingerprint, "choice.json"), { version: CHOICE_VERSION, sections }),
    async loadChoice(fingerprint) {
      const path = pathOf(fingerprint, "choice.json");
      let text: string;
      try {
        text = await readFile(path, "utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
        throw error;
      }
      return parseChoice(text) ?? Promise.reject(new UnreadableChoice(path));
    },
  };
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

/** Replaces the file in one step, so an interrupted save never leaves half of it. */
async function saveJson(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const draft = `${path}.${process.pid}.tmp`;
  try {
    await writeFile(draft, `${JSON.stringify(value)}\n`, { flush: true });
    await rename(draft, path);
  } catch (error) {
    await rm(draft, { force: true });
    throw error;
  }
}
