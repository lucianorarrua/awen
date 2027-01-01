import { createHash } from "node:crypto";
import { FORMULA_RULES, type Spoken } from "./spoken-form.ts";
import type { AlignedChapter } from "./alignment.ts";
import type { Section } from "./book.ts";
import { COMPARISON } from "./comparison.ts";
import { toNarrate, type Reading, type Told } from "./narration.ts";
import type { Aligner, Encode, Findings, NarratedChapter, NarratedSentence, Narration, NarrationModel, Range, ToNarrate, Transcriber } from "./ports.ts";

/**
 * Goes up when a finished chapter would come out differently from the same passages: how they are trimmed and levelled,
 * the pauses, how words are placed, how the audio is encoded, or what is saved of a chapter.
 */
const VERSION = 1;

/** How the sentences with formulas are said, by their position. */
export type SpokenForms = ReadonlyMap<number, Spoken>;

/** Reads a chapter aloud into the files of a Book Package, which has its sentences as they are written, whatever is said. */
export async function narrateChapter({ start, blocks }: Section, narration: Narration, encode: Encode, spoken: SpokenForms = new Map()): Promise<NarratedChapter> {
  const sentences = toNarrate(blocks);
  const toSay = sentences.map((sentence): ToNarrate => {
    const { text, words, readings } = spoken.get(sentence.at) ?? sentence;
    return { text, words, endsBlock: sentence.endsBlock, ...(readings && { readings }) };
  });
  const inMs = (samples: number): number => Math.round((samples / narration.sampleRate) * 1000);
  const timed: NarratedSentence[] = [];
  let said = 0;
  async function* samples() {
    for await (const passage of narration.narrate(toSay)) {
      const { at, text, words } = sentences[timed.length]!;
      const timesOf = ({ from, to }: Range) => ({ startMs: inMs(said + from), endMs: inMs(said + to) });
      const places = spoken.get(at)?.placesOf(passage.words) ?? passage.words;
      timed.push({ at, text, ...timesOf(passage.spoken), words: words.map((word, i) => ({ ...word, ...(places[i] && timesOf(places[i])) })) });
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

/**
 * What identifies each finished chapter of a Book: everything that changes how it sounds or what is known about it. Without
 * `spoken`, it is the chapter with every sentence said as it is written.
 */
export function chapterKeys({ voice, decoder, model, transcriber, aligner, names }: Made): (chapter: Section, spoken?: SpokenForms) => string {
  const how = [VERSION, COMPARISON, model.id, voice, decoder, transcriber.id, aligner.id, [...names].sort()];
  return ({ start, blocks }, spoken) => {
    const saying = (at: number) => (spoken?.has(at) ? [spoken.get(at)!.text, FORMULA_RULES] : []);
    return createHash("sha256").update(JSON.stringify([how, start, blocks.map((block) => block.map(({ at, text }) => [at, text, ...saying(at)]))])).digest("hex");
  };
}

/** What a person should know about a chapter, from what was told while it was made. Its words are those that are written. */
export function findingsOf({ blocks }: NarratedChapter, told: Told[], { failed }: AlignedChapter): Findings {
  const sentences = blocks.flatMap((block) => block.sentences);
  const words = sentences.flatMap((sentence) => sentence.words);
  const toListen: Findings["toListen"] = [];
  let at = 0;
  for (const [i, { text: spoken, differences, seconds }] of told.entries()) {
    const { text } = sentences[i]!;
    if (differences.length) toListen.push({ at, text, ...(spoken !== text && { spoken }), differences });
    at += seconds;
  }
  const unplaced = words.filter(({ startMs }) => startMs === undefined).length;
  return { passages: told.length, redone: told.filter(({ takes }) => takes > 1).length, toListen, words: words.length, unplaced, unaligned: failed.map((i) => sentences[i]!.text) };
}
