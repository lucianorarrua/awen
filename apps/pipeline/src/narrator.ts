import { isCancel, select } from "@clack/prompts";
import { join } from "node:path";
import { toBook, type Sentence } from "./book.ts";
import { CANCELLED, type Terminal } from "./choose.ts";
import { cleaningUp } from "./cleanup.ts";
import { saveFile } from "./files.ts";
import { chosenBefore, languageOf } from "./generate.ts";
import { printable } from "./listing.ts";
import { narrationWith, toNarrate } from "./narration.ts";
import { checkEncoder, type Environment } from "./opus.ts";
import { Refusal, type BookReader, type Decoder, type Encode, type NarrationModel, type Progress, type Voice } from "./ports.ts";

/** A sample ends with the first sentence that gets here, so it lasts about 30 seconds. */
const SAMPLE_SECONDS = 22;

export type NarratorOptions = {
  /** Saved without making samples. */
  choose: string | undefined;
  /** Whose samples to make. By default, those that are suggested. */
  voices: string[] | undefined;
  /** The chapter the samples are read from, counted from 1. */
  chapter: number;
  decoder: Decoder | undefined;
  language: string | undefined;
};

type Tools = { reader: BookReader; progress: Progress; model: NarrationModel; encode: Encode; samplesFolder(fingerprint: string): string };

/** Lets the person hear voices read the start of a chapter of their Book, and keeps the one they choose as its Narrator. */
export async function narrator(path: string, options: NarratorOptions, { reader, progress, model, encode, samplesFolder }: Tools, { stdin, stdout, env }: Terminal & { env: Environment }): Promise<number> {
  const content = await reader.read(path);
  const book = toBook(content);
  const chapters = await chosenBefore(book, progress, path);
  const before = await progress.loadNarration(book.fingerprint);
  const decoder = options.decoder ?? before?.decoder ?? "small";
  const save = async (name: string) => {
    // Read again: making the samples takes minutes, and chapters may have been generated meanwhile.
    const latest = await progress.loadNarration(book.fingerprint);
    await progress.saveNarration(book.fingerprint, { narrator: name, decoder, chapters: latest?.chapters ?? [] });
    stdout.write(`${name} is the Narrator of this book${decoder === "full" ? ", with the full decoder" : ""}.\n`);
  };

  if (options.choose) {
    await save(voiceNamed(options.choose, model).name);
    return 0;
  }

  const voices = options.voices?.map((name) => voiceNamed(name, model)) ?? model.voices.filter(({ suggestedFor }) => suggestedFor);
  const chapter = chapters[options.chapter - 1];
  if (!chapter) throw new Refusal(`There is no chapter ${options.chapter}: the book has ${chapters.length}.`);
  await model.check(languageOf(content, options.language), decoder);
  await checkEncoder(env);

  const folder = samplesFolder(book.fingerprint);
  stdout.write(`Reading the start of "${printable(chapter.title)}" with ${voices.length} ${voices.length === 1 ? "voice" : "voices"}. Each takes about a minute.\n`);
  await cleaningUp(
    () => model.close(),
    async () => {
      for (const voice of voices) {
        // A chapter that is too short for a sample goes on into the next ones.
        const blocks = chapters.slice(options.chapter - 1).flatMap((one) => one.blocks);
        const { audio, text } = await sample(blocks, narrationWith(model, progress, { fingerprint: book.fingerprint, voice: voice.name, decoder }), encode);
        const file = join(folder, `${voice.name}${decoder === "full" ? " full" : ""}`);
        await saveFile(`${file}.mp3`, audio);
        await saveFile(`${file}.txt`, `${text}\n`);
        stdout.write(`  ${describe(voice)}\n    ${file}.mp3\n`);
      }
    },
  );

  if (!stdin.isTTY || !stdout.isTTY) {
    stdout.write(`\nListen to them, and choose with --choose, such as --choose ${voices[0]!.name}.\n`);
    return 0;
  }
  const answer = await select({
    message: "Listen to them. Which one should read this book? Arrows to choose, Enter to save, Escape to leave.",
    options: voices.map((voice) => ({ value: voice.name, label: describe(voice) })),
    initialValue: before?.narrator,
    input: stdin,
    output: stdout,
  });
  if (isCancel(answer)) {
    stdout.write("Nothing changed.\n");
    return CANCELLED;
  }
  await save(answer);
  return 0;
}

const describe = ({ name, description, suggestedFor }: Voice): string => `${name}, ${description}${suggestedFor ? ` (suggested for ${suggestedFor})` : ""}`;

function voiceNamed(name: string, { voices }: NarrationModel): Voice {
  const voice = voices.find((one) => one.name.toLowerCase() === name.trim().toLowerCase());
  if (voice) return voice;
  throw new Refusal(`There is no voice called "${name}". There are: ${voices.map((one) => one.name).join(", ")}.`);
}

/** The start of some text, sentence by sentence until it is long enough. */
async function sample(blocks: Sentence[][], narration: ReturnType<typeof narrationWith>, encode: Encode): Promise<{ audio: Buffer; text: string }> {
  const sentences = toNarrate(blocks);
  const said: string[] = [];
  async function* samples() {
    let length = 0;
    for await (const passage of narration.narrate(sentences)) {
      said.push(sentences[said.length]!.text);
      yield passage.samples;
      length += passage.samples.length;
      if (length >= SAMPLE_SECONDS * narration.sampleRate) return;
    }
  }
  const audio = await encode(samples(), narration.sampleRate);
  return { audio, text: said.join(" ") };
}
