import { basename, join, resolve } from "node:path";
import type { Writable } from "node:stream";
import { parseArgs } from "node:util";
import type { Terminal } from "./choose.ts";
import { claudeCode } from "./claude-code.ts";
import { epubReader } from "./epub/reader.ts";
import { dataFolder, progressIn } from "./files.ts";
import { parseChapters } from "./chapter-numbers.ts";
import { imageFlattener, imagePreparer } from "./images.ts";
import { generate, type GenerateOptions } from "./generate.ts";
import { inspect } from "./inspect.ts";
import { printable } from "./listing.ts";
import { narrator, type NarratorOptions } from "./narrator.ts";
import { languageTag } from "./language.ts";
import { mp3Encoder, opusEncoder, type Environment } from "./opus.ts";
import { DECODERS, Refusal, UnreadableBook, UnreadableChoice, type Decoder } from "./ports.ts";
import { zonos3 } from "./zonos3/model.ts";
import { fusealign } from "./fusealign/model.ts";
import { parakeet } from "./parakeet/model.ts";
import { formulaReaderWith } from "./formula-reader.ts";
import { reviewFormulas, type FormulasOptions } from "./review.ts";
import { translatorWith } from "./translator.ts";
import { RELEASE } from "./release.ts";
import { setup, type Release } from "./setup.ts";

export type Io = Terminal & {
  stderr: Writable;
  env: Environment;
};

const USAGE = `Usage:
  awen setup [--full-decoder]
  awen inspect <book.epub>
  awen narrator <book.epub> [options]
  awen formulas <book.epub> [options]
  awen generate <book.epub> --translate-to <language> [options]

setup gets the voice model, the transcriber that checks it and the aligner that
finds each word in the audio, and builds what runs them. About 2.5 GB, once.

  --full-decoder             Also get the full decoder, another 2.2 GB

inspect shows the sections of a book, and lets you choose which to narrate.

narrator reads the start of a chapter with several voices, and keeps the one you
choose as the Narrator of the book.

  --voices <names>           Whose samples to make, such as rupert,imogen. By default, the suggested ones
  --chapter <number>         Which chapter the samples are read from. By default, 1
  --choose <name>            Keep this Narrator, without making samples
  --decoder <small|full>     The decoder of the book. By default, the one it has, or small
  --language <language>      The language of the book, when its file does not say it well

formulas proposes how the formulas of chapters are read aloud, and lets you check
and change each one. They are read with Claude Code on your subscription: the
formulas, their images and the sentences around them are sent to Anthropic.

  --chapters <numbers>       Which chapters, such as 2 or 1,3-5, or all. Without it, they are
                             listed
  --language <language>      The language of the book, when its file does not say it well

generate translates and narrates chapters of an inspected book into a .awen file
for the phone. The translations are made with Claude Code on your subscription:
the text of the chapters is sent to Anthropic.

  --translate-to <language>  The language of the translations, such as es
  --chapters <numbers>       Which chapters, such as 2 or 1,3-5, or all. Without it, they are
                             listed
  --output <file.awen>       Where to write it. By default, in this folder
  --language <language>      The language of the book, when its file does not say it well
  --binding <name>           How to suggest showing it on the phone: woven or ruled
  --decoder <small|full>     The decoder of these chapters. By default, that of the book
`;

const OPTIONS = {
  "translate-to": { type: "string" },
  chapters: { type: "string" },
  output: { type: "string" },
  language: { type: "string" },
  binding: { type: "string" },
  decoder: { type: "string" },
  voices: { type: "string" },
  chapter: { type: "string" },
  choose: { type: "string" },
  "full-decoder": { type: "boolean" },
} as const;

/** Which options each command takes. */
const TAKES: Record<Command["name"], (keyof typeof OPTIONS)[]> = {
  setup: ["full-decoder"],
  inspect: [],
  narrator: ["voices", "chapter", "choose", "decoder", "language"],
  formulas: ["chapters", "language"],
  generate: ["translate-to", "chapters", "output", "language", "binding", "decoder"],
};

type Command =
  | { name: "setup"; path: ""; fullDecoder: boolean }
  | { name: "inspect"; path: string }
  | { name: "narrator"; path: string; options: NarratorOptions }
  | { name: "formulas"; path: string; options: FormulasOptions }
  | { name: "generate"; path: string; options: GenerateOptions };

/** Undefined when what was asked for is help. Throws when it makes no sense. */
function parseCommand(args: string[]): Command | undefined {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { help: { type: "boolean", short: "h" }, ...OPTIONS } });
  if (values.help) return undefined;
  const [name, path, ...rest] = positionals;
  if (name !== "setup" && name !== "inspect" && name !== "narrator" && name !== "formulas" && name !== "generate") throw new TypeError("Say what to do: setup, inspect, narrator, formulas or generate.");
  const extra = Object.keys(values).find((option) => !TAKES[name].includes(option as keyof typeof OPTIONS));
  if (extra) {
    const takers = Object.entries(TAKES).filter(([, options]) => options.includes(extra as keyof typeof OPTIONS));
    throw new TypeError(`--${extra} is only for ${takers.map(([command]) => command).join(" and ")}.`);
  }
  if (name === "setup") {
    if (path) throw new TypeError("setup does not take a book.");
    return { name, path: "", fullDecoder: values["full-decoder"] ?? false };
  }
  if (!path || rest.length) throw new TypeError(`Say which book to ${name === "narrator" ? "choose the Narrator of" : name === "formulas" ? "read the formulas of" : name}.`);
  if (name === "inspect") return { name, path };

  const language = values.language === undefined ? undefined : parseLanguage(values.language);
  const decoder = values.decoder === undefined ? undefined : parseDecoder(values.decoder);
  if (name === "narrator") {
    const { chapter = "1", choose, voices } = values;
    if (!/^\d{1,6}$/.test(chapter) || Number(chapter) < 1) throw new TypeError(`"${chapter}" is not the number of a chapter.`);
    const names = voices?.split(",").filter((voice) => voice.trim());
    if (names && !names.length) throw new TypeError("--voices needs a name, such as --voices rupert.");
    return { name, path, options: { choose, voices: names, chapter: Number(chapter), decoder, language } };
  }

  const { output, binding } = values;
  const chapters = values.chapters === undefined ? undefined : parseChapters(values.chapters);
  if (name === "formulas") return { name, path, options: { chapters, language } };
  if (!values["translate-to"]) throw new TypeError("Say the language of the translations, such as --translate-to es.");
  // Also keeps a slip from replacing the book itself.
  if (output !== undefined && !/[^/\\]\.awen$/.test(output)) throw new TypeError("The name of the output has to end in .awen.");
  if (binding !== undefined && !binding.trim()) throw new TypeError("--binding needs a name.");
  return {
    name,
    path,
    options: {
      translationLanguage: parseLanguage(values["translate-to"]),
      language,
      chapters,
      output,
      binding: binding?.trim(),
      decoder,
    },
  };
}

function parseDecoder(text: string): Decoder {
  const decoder = DECODERS.find((one) => one === text);
  if (!decoder) throw new TypeError(`"${text}" is not a decoder. Use small or full.`);
  return decoder;
}

function parseLanguage(text: string): string {
  const tag = languageTag(text);
  if (!tag) throw new TypeError(`"${text}" is not the code of a language, such as en, es or pt-BR.`);
  return tag;
}

/** Runs a command and returns its exit code: 1 when it cannot finish, 2 when it was asked wrongly. */
export async function main(args: string[], io: Io, release: Release = RELEASE): Promise<number> {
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

  const data = dataFolder(io.env);
  const tools = { reader: epubReader, progress: progressIn(data), model: zonos3(data, io.env), transcriber: parakeet(data, io.env), aligner: fusealign(data, io.env), encode: opusEncoder(io.env) };
  const pageOf = (fingerprint: string) => join(data, "books", fingerprint, "formulas.html");
  const samplesFolder = (fingerprint: string) => join(data, "books", fingerprint, "samples");
  try {
    switch (command.name) {
      case "setup":
        return await setup(data, release, command, io.env, io.stdout);
      case "inspect":
        return await inspect(command.path, tools, io);
      case "narrator":
        return await narrator(command.path, command.options, { ...tools, encode: mp3Encoder(io.env), samplesFolder }, io);
      case "formulas":
        return await reviewFormulas(command.path, command.options, { ...tools, formulaReader: formulaReaderWith(claudeCode(io.env)), flatten: imageFlattener(io.env), pageOf }, io);
      case "generate":
        return await generate(command.path, command.options, { ...tools, translator: translatorWith(claudeCode(io.env)), prepare: imagePreparer(io.env), flatten: imageFlattener(io.env) }, io);
    }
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
