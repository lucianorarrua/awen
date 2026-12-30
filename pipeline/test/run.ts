import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { main } from "../src/main.ts";
import { epub, type EpubOptions } from "./make-epub.ts";

export const tempFolder = (): Promise<string> => mkdtemp(join(tmpdir(), "awen-test-"));

export type Result = { code: number; out: string; err: string; data: string };

/** Runs a command as a person would, without a terminal unless `keys` are given. */
export async function run(args: string[], options: { data?: string; keys?: string[] } = {}): Promise<Result> {
  const data = options.data ?? (await tempFolder());
  const stream = () => Object.assign(new PassThrough(), { isTTY: options.keys !== undefined, columns: 100, rows: 30, setRawMode() {} });
  const [stdin, stdout, stderr] = [stream(), stream(), stream()];
  let out = "";
  let err = "";
  const keys = [...(options.keys ?? [])];
  let asked = false;
  stdout.on("data", (chunk) => {
    out += chunk;
    if (asked || !out.includes("space to change")) return;
    asked = true;
    const next = () => {
      const key = keys.shift();
      if (key === undefined) return;
      stdin.write(key);
      setTimeout(next, 5);
    };
    setTimeout(next, 5);
  });
  stderr.on("data", (chunk) => (err += chunk));
  const code = await main(args, { stdin, stdout, stderr, env: { AWEN_DATA_DIR: data } });
  await new Promise(setImmediate);
  return { code, out, err, data };
}

export async function save(content: Buffer | string, name = "book.epub"): Promise<string> {
  const path = join(await tempFolder(), name);
  await writeFile(path, content);
  return path;
}

export async function inspect(book: EpubOptions | Buffer, options: { data?: string; keys?: string[] } = {}): Promise<Result> {
  return run(["inspect", await save(Buffer.isBuffer(book) ? book : epub(book))], options);
}

/** The listing's rows as `[x] words title`, without the notices at the end. */
export const rows = (result: Result): string[] =>
  result.out.split("\n").flatMap((line) => {
    const row = /^ {2}(\[[x ]\]) +([\d,]+) {2}(.+?)(?: {2,}.*)?$/.exec(line);
    return row ? [`${row[1]} ${row[2]} ${row[3]}`] : [];
  });

export type SavedBook = {
  fingerprint: string;
  sections: { title: string; start: number; end: number; words: number; sentences: { at: number; text: string }[] }[];
};

/** What the command left in the data folder for the only book in it. */
export async function savedBook(data: string): Promise<SavedBook> {
  const [folder, ...others] = await readdir(join(data, "books"));
  if (!folder || others.length) throw new Error("expected exactly one saved book");
  return JSON.parse(await readFile(join(data, "books", folder, "book.json"), "utf8"));
}

export const sentences = async (result: Result): Promise<string[]> =>
  (await savedBook(result.data)).sections.flatMap((section) => section.sentences.map((sentence) => sentence.text));
