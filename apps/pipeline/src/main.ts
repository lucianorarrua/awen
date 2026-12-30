import { basename, resolve } from "node:path";
import type { Writable } from "node:stream";
import { parseArgs } from "node:util";
import type { Terminal } from "./choose.ts";
import { epubReader } from "./epub/reader.ts";
import { dataFolder, progressIn } from "./files.ts";
import { inspect } from "./inspect.ts";
import { printable } from "./listing.ts";
import { UnreadableBook, UnreadableChoice } from "./ports.ts";

export type Io = Terminal & {
  stderr: Writable;
  env: Record<string, string | undefined>;
};

const USAGE = `Usage: awen inspect <book.epub>

Shows the sections of a book, and lets you choose which to narrate.
`;

/** Runs a command and returns its exit code: 1 when it cannot finish, 2 when it was asked wrongly. */
export async function main(args: string[], io: Io): Promise<number> {
  let path: string;
  try {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { help: { type: "boolean", short: "h" } } });
    if (values.help) {
      io.stdout.write(USAGE);
      return 0;
    }
    const [command, file, ...rest] = positionals;
    if (command !== "inspect" || !file || rest.length) throw new TypeError("Say which book to inspect.");
    path = file;
  } catch (error) {
    io.stderr.write(`${(error as Error).message}\n\n${USAGE}`);
    return 2;
  }

  try {
    return await inspect(path, { reader: epubReader, progress: progressIn(dataFolder(io.env)) }, io);
  } catch (error) {
    io.stderr.write(`${explain(error, path)}\n`);
    return 1;
  }
}

function explain(error: unknown, path: string): string {
  if (error instanceof UnreadableBook) {
    const name = basename(path);
    const detail = printable(error.message);
    switch (error.reason) {
      case "missing":
        return `There is no file at ${resolve(path)}.`;
      case "folder":
        return `${resolve(path)} is a folder, not an EPUB file.`;
      case "not-epub":
        return `${name} is not an EPUB file.${detail && ` ${detail}`}`;
      case "protected":
        return `${name} has copy protection${detail && ` (${detail})`}, so awen cannot read it. Use a copy without protection.`;
      case "damaged":
        return `${name} is damaged: ${detail}. Try getting the file again.`;
      case "no-text":
        return `${name} has no text to narrate. Its pages may be images.`;
    }
  }
  if (error instanceof UnreadableChoice) return `The saved choice in ${error.message} cannot be read. Fix or delete that file.`;
  // The system's own errors say what failed, and where when it was a file that would not open. Anything else is a bug, and keeps its trace.
  if (error instanceof Error && "syscall" in error) return `awen could not finish: ${error.message}`;
  throw error;
}
