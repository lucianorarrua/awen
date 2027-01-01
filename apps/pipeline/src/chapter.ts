import { createHash } from "node:crypto";
import type { AlignedChapter } from "./alignment.ts";
import type { Section } from "./book.ts";
import { COMPARISON } from "./comparison.ts";
import { toNarrate, type Reading, type Told } from "./narration.ts";
import type { Aligner, Encode, Findings, NarratedChapter, NarratedSentence, Narration, NarrationModel, Range, Transcriber } from "./ports.ts";

/**
 * Goes up when a finished chapter would come out differently from the same passages: how they are trimmed and levelled,
 * the pauses, how words are placed, how the audio is encoded, or what is saved of a chapter.
 */
const VERSION = 1;

/** Reads a chapter aloud into the files of a Book Package. */
export async function narrateChapter({ start, blocks }: Section, narration: Narration, encode: Encode): Promise<NarratedChapter> {
  const sentences = toNarrate(blocks);
  const inMs = (samples: number): number => Math.round((samples / narration.sampleRate) * 1000);
  const timed: NarratedSentence[] = [];
  let said = 0;
  async function* samples() {
    for await (const passage of narration.narrate(sentences)) {
      const { at, text, words } = sentences[timed.length]!;
      const timesOf = ({ from, to }: Range) => ({ startMs: inMs(said + from), endMs: inMs(said + to) });
      timed.push({ at, text, ...timesOf(passage.spoken), words: words.map((word, i) => ({ ...word, ...(passage.words[i] && timesOf(passage.words[i])) })) });
      said += passage.samples.length;
      yield passage.samples;
    }
  }
  const sound = await encode(samples(), narration.sampleRate);
  if (timed.length !== sentences.length) throw new Error(`${timed.length} of ${sentences.length} sentences were narrated`);
  let packed = 0;
  const audio = `chapters/${start}.opus`;
  return {
    durationMs: inMs(said),
    blocks: blocks.map(({ length }) => ({ type: "text", sentences: timed.slice(packed, (packed += length)) })),
    audio,
    files: [{ path: audio, read: async () => sound }],
  };
}

type Made = Omit<Reading, "fingerprint"> & { model: NarrationModel; transcriber: Transcriber; aligner: Aligner; names: ReadonlySet<string> };

/** What identifies each finished chapter of a Book: everything that changes how it sounds or what is known about it. */
export function chapterKeys({ voice, decoder, model, transcriber, aligner, names }: Made): (chapter: Section) => string {
  const how = [VERSION, COMPARISON, model.id, voice, decoder, transcriber.id, aligner.id, [...names].sort()];
  return ({ start, blocks }) => createHash("sha256").update(JSON.stringify([how, start, blocks.map((block) => block.map(({ at, text }) => [at, text]))])).digest("hex");
}

/** What a person should know about a chapter, from what was told while it was made. */
export function findingsOf(told: Told[], { words, unplaced, failed }: AlignedChapter): Findings {
  const toListen: Findings["toListen"] = [];
  let at = 0;
  for (const { text, differences, seconds } of told) {
    if (differences.length) toListen.push({ at, text, differences });
    at += seconds;
  }
  return { passages: told.length, redone: told.filter(({ takes }) => takes > 1).length, toListen, words, unplaced, unaligned: failed };
}
