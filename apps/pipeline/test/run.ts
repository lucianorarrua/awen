import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import "./guard.ts";
import { PassThrough } from "node:stream";
import { main } from "../src/main.ts";
import { fakeClaude } from "./fake-claude.ts";
import { epub, type EpubOptions } from "./make-epub.ts";

export const tempFolder = (): Promise<string> => mkdtemp(join(tmpdir(), "awen-test-"));

const claude = await fakeClaude();

/** A PATH where `claude` is the fake one. Without it, `guard.ts` leaves only one that fails. */
export const withClaude = (path = process.env.PATH): string => `${claude.folder}${delimiter}${path}`;

export type Result = { code: number; out: string; err: string; data: string };

export type Options = {
  data?: string;
  /** Typed once the choice is on screen. Without them there is no terminal. */
  keys?: string[];
  /** Only one end is a terminal, as when the output goes to a file. */
  redirected?: "stdin" | "stdout";
  /** How wide the terminal is. */
  columns?: number;
  env?: Record<string, string>;
};

/** Runs a command as a person would, without a terminal unless `keys` say otherwise. */
export async function run(args: string[], options: Options = {}): Promise<Result> {
  const data = options.data ?? (await tempFolder());
  const stream = (name?: string) => Object.assign(new PassThrough(), { isTTY: options.redirected ? options.redirected !== name : options.keys !== undefined, columns: options.columns ?? 100, rows: 30, setRawMode() {} });
  const [stdin, stdout, stderr] = [stream("stdin"), stream("stdout"), stream()];
  let out = "";
  let err = "";
  const keys = [...(options.keys ?? [])];
  let asked = false;
  stdout.on("data", (chunk) => {
    out += chunk;
    if (asked || !/space to change|Arrows to choose/.test(out.replace(/\x1b\[[\d;?]*[a-zA-Z]|\s*\u2502\s*|\s+/g, " "))) return;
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
  const code = await main(args, { stdin, stdout, stderr, env: { PATH: withClaude(), AWEN_DATA_DIR: data, ...options.env } });
  await new Promise(setImmediate);
  return { code, out, err, data };
}

export async function save(content: Buffer | string): Promise<string> {
  const path = join(await tempFolder(), "book.epub");
  await writeFile(path, content);
  return path;
}

export async function inspect(book: EpubOptions | Buffer, options: Options = {}): Promise<Result> {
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
  const book = JSON.parse(await readFile(join(data, "books", folder, "book.json"), "utf8"));
  for (const section of book.sections) section.sentences = section.blocks.flat();
  return book;
}

export const sentences = async (result: Result): Promise<string[]> =>
  (await savedBook(result.data)).sections.flatMap((section) => section.sentences.map((sentence) => sentence.text));
