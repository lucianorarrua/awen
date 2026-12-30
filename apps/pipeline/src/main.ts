import { basename, resolve } from "node:path";
import type { Writable } from "node:stream";
import { parseArgs } from "node:util";
import type { Terminal } from "./choose.ts";
import { epubReader } from "./epub/reader.ts";
import { dataFolder, progressIn } from "./files.ts";
import { generate, parseChapters, type GenerateOptions } from "./generate.ts";
import { inspect } from "./inspect.ts";
import { printable } from "./listing.ts";
import { languageTag } from "./language.ts";
import { opusEncoder, type Environment } from "./opus.ts";
import { Refusal, UnreadableBook, UnreadableChoice } from "./ports.ts";
import { silence } from "./silence.ts";

export type Io = Terminal & {
  stderr: Writable;
  env: Environment;
};

const USAGE = `Usage:
  awen inspect <book.epub>
  awen generate <book.epub> --translate-to <language> [options]

inspect shows the sections of a book, and lets you choose which to narrate.

generate turns chapters of an inspected book into a .awen file for the phone.
There is no voice yet, so its audio is silence.

  --translate-to <language>  The language of the translations, such as es
  --chapters <numbers>       Which chapters, such as 2 or 1,3-5
  --output <file.awen>       Where to write it. By default, in this folder
  --language <language>      The language of the book, when its file does not say it well
  --binding <name>           How to suggest showing it on the phone: woven or ruled
`;

const GENERATE_OPTIONS = {
  "translate-to": { type: "string" },
  chapters: { type: "string" },
  output: { type: "string" },
  language: { type: "string" },
  binding: { type: "string" },
} as const;

type Command = { name: "inspect"; path: string } | { name: "generate"; path: string; options: GenerateOptions };

/** Undefined when what was asked for is help. Throws when it makes no sense. */
function parseCommand(args: string[]): Command | undefined {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { help: { type: "boolean", short: "h" }, ...GENERATE_OPTIONS } });
  if (values.help) return undefined;
  const [name, path, ...rest] = positionals;
  if (name !== "inspect" && name !== "generate") throw new TypeError("Say what to do: inspect or generate.");
  if (!path || rest.length) throw new TypeError(`Say which book to ${name}.`);
  if (name === "inspect") {
    const extra = Object.keys(values)[0];
    if (extra) throw new TypeError(`--${extra} is only for generate.`);
    return { name, path };
  }
  const { chapters, output, binding } = values;
  if (!values["translate-to"]) throw new TypeError("Say the language of the translations, such as --translate-to es.");
  // Also keeps a slip from replacing the book itself.
  if (output !== undefined && !/[^/\\]\.awen$/.test(output)) throw new TypeError("The name of the output has to end in .awen.");
  if (binding !== undefined && !binding.trim()) throw new TypeError("--binding needs a name.");
  return {
    name,
    path,
    options: {
      translationLanguage: parseLanguage(values["translate-to"]),
      language: values.language === undefined ? undefined : parseLanguage(values.language),
      chapters: chapters === undefined ? undefined : parseChapters(chapters),
      output,
      binding: binding?.trim(),
    },
  };
}

function parseLanguage(text: string): string {
  const tag = languageTag(text);
  if (!tag) throw new TypeError(`"${text}" is not the code of a language, such as en, es or pt-BR.`);
  return tag;
}

/** Runs a command and returns its exit code: 1 when it cannot finish, 2 when it was asked wrongly. */
export async function main(args: string[], io: Io): Promise<number> {
  let command: Command | undefined;
  try {
    command = parseCommand(args);
  } catch (error) {
    io.stderr.write(`${(error as Error).message}\n\n${USAGE}`);
    return 2;
  }

  if (!command) {
    io.stdout.write(USAGE);
    return 0;
  }

  const tools = { reader: epubReader, progress: progressIn(dataFolder(io.env)), narration: silence, encode: opusEncoder(io.env) };
  try {
    return command.name === "inspect" ? await inspect(command.path, tools, io) : await generate(command.path, command.options, tools, io);
  } catch (error) {
    io.stderr.write(`${explain(error, command.path)}\n`);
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
  if (error instanceof Refusal) return printable(error.message);
  // The system's own errors say what failed, and where when it was a file that would not open. Anything else is a bug, and keeps its trace.
  if (error instanceof Error && "syscall" in error) return `awen could not finish: ${error.message}`;
  throw error;
}
