import { createHash } from "node:crypto";
import { wordsIn, type Sentence } from "./book.ts";
import { differences, type Difference } from "./comparison.ts";
import { loudness } from "./loudness.ts";
import { Unheard, Unsayable, type Decoder, type Narration, type NarrationModel, type Progress, type Range, type Saying, type ToNarrate, type Transcriber } from "./ports.ts";

/** Every passage ends up this loud, in LUFS. */
const LOUDNESS = -20;
/** Peaks above this are bent down instead of being cut. */
const KNEE = 10 ** (-1.5 / 20);
/** Pauses after a passage, in seconds. */
const [SENTENCE_PAUSE, BLOCK_PAUSE] = [0.3, 0.6];
/** Every first try uses the same one, so that it can be asked for again. */
export const FIRST_SEED = 1;

/** The sentences of some blocks, as a narration takes them. */
export const toNarrate = (blocks: Sentence[][]): (Sentence & ToNarrate)[] =>
  blocks.flatMap((block) => block.map((sentence, i) => ({ ...sentence, words: wordsIn(sentence.text), endsBlock: i === block.length - 1 })));

/** Which Book is being read, and how. */
export type Reading = { fingerprint: string; voice: string; decoder: Decoder };

/** How many times a sentence is said, at most, while what is heard does not match it. */
const TAKES = 3;
/** Silence around what the transcriber hears, in seconds, so that it does not miss the first and last sounds. */
const AROUND = 0.3;

export type Told = {
  text: string;
  characters: number;
  /** How long saying and checking it took, and is undefined when both had already been done. */
  ms: number | undefined;
  /** Whether that includes saying it from the start, and not only what an earlier run left to do. */
  whole: boolean;
  /** How many of those went into listening to it and saying it again. */
  checkMs: number;
  /** How many times it was said. */
  takes: number;
  /** What the take that was kept still gets wrong. */
  differences: Difference[];
  /** How long it lasts in the narration, with the pause after it. */
  seconds: number;
};

/** Told after each passage. */
export type OnPassage = (passage: Told) => void;

/**
 * Reads with one voice, one passage for each sentence, and keeps what the model says so that it is only said once.
 * With a transcriber, a sentence that is not heard as written is said again with another seed, and the best is kept.
 * One that the model could not say is said again too, and rejects when no seed works.
 */
export function narrationWith(
  model: NarrationModel,
  progress: Progress,
  { fingerprint, voice, decoder }: Reading,
  { transcriber, names, onPassage = () => {} }: { transcriber?: Transcriber; /** The words that the Book uses as names. */ names?: ReadonlySet<string>; onPassage?: OnPassage } = {},
): Narration {
  const { sampleRate } = model;

  async function take(text: string, seed: number) {
    const how = { voice, decoder, seed };
    const key = passageKey(model.id, text, how);
    let said = await progress.loadPassage(fingerprint, key);
    const fresh = !said;
    if (!said) {
      said = await model.say(text, how);
      await progress.savePassage(fingerprint, key, said, sampleRate);
    }
    return { key, fresh, speech: levelled(trimmed(said, sampleRate), sampleRate) };
  }

  async function listen(transcriber: Transcriber, text: string, key: string, speech: Int16Array) {
    let heard = await progress.loadHeard(fingerprint, key, transcriber.id);
    const fresh = heard === undefined;
    if (heard === undefined) {
      const around = new Int16Array(speech.length + 2 * Math.round(AROUND * sampleRate));
      around.set(speech, Math.round(AROUND * sampleRate));
      heard = await transcriber.transcribe(around, sampleRate).catch((error: unknown) => {
        throw error instanceof Unheard ? new Unheard(error.reason, error.log, text) : error;
      });
      await progress.saveHeard(fingerprint, key, transcriber.id, heard);
    }
    return { fresh, heard };
  }

  /** The take with the fewest wrong words, and the first of those. Those that could not be said count as tries. */
  async function sayUntilRight(text: string, readings: Range[] | undefined) {
    const start = performance.now();
    let checkMs = 0;
    let fresh = false;
    let whole = false;
    let kept: { speech: Int16Array; differences: Difference[]; wrong: number } | undefined;
    let takes = 0;
    let unsaid = "";
    while (takes < TAKES && kept?.wrong !== 0) {
      const before = performance.now();
      const one = await take(text, FIRST_SEED + takes++).catch((error: unknown) => {
        if (!(error instanceof Unsayable)) throw error;
        unsaid = error.reason;
      });
      if (!one) {
        fresh = true;
        whole ||= takes === 1;
        if (takes > 1) checkMs += performance.now() - before;
        continue;
      }
      fresh ||= one.fresh;
      whole ||= takes === 1 && one.fresh;
      const saidAt = performance.now();
      let found: Difference[] = [];
      if (transcriber) {
        const { heard, fresh: heardNow } = await listen(transcriber, text, one.key, one.speech);
        fresh ||= heardNow;
        found = differences(text, heard, names, readings);
      }
      // A first take that had to be said is what it would take without checking.
      checkMs += performance.now() - (takes === 1 ? saidAt : before);
      const wrong = found.reduce((sum, { words }) => sum + words, 0);
      if (!kept || wrong < kept.wrong) kept = { speech: one.speech, differences: found, wrong };
    }
    if (!kept) throw new Unsayable(unsaid, ` in ${takes} tries`);
    return { ...kept, takes, whole, ms: fresh ? performance.now() - start : undefined, checkMs: fresh ? checkMs : 0 };
  }

  return {
    sampleRate,
    async *narrate(sentences) {
      for (const { text, words, readings, endsBlock } of sentences) {
        const { speech, differences, takes, whole, ms, checkMs } = await sayUntilRight(text, readings);
        const samples = new Int16Array(speech.length + Math.round((endsBlock ? BLOCK_PAUSE : SENTENCE_PAUSE) * sampleRate));
        samples.set(speech);
        // The model says nothing about where each word is.
        yield { samples, spoken: { from: 0, to: speech.length }, words: words.map(() => undefined) };
        onPassage({ text, characters: text.length, ms, whole, checkMs, takes, differences, seconds: samples.length / sampleRate });
      }
    },
  };
}

/** What identifies a passage: everything that changes how it sounds. */
export const passageKey = (model: string, text: string, { voice, decoder, seed }: Saying): string =>
  createHash("sha256").update(JSON.stringify([model, voice, decoder, seed, text])).digest("hex");

/** Without the silence around what is said, and fading in and out so that the cut is not heard. */
export function trimmed(samples: Int16Array, sampleRate: number): Int16Array {
  const frame = Math.max(Math.round(sampleRate / 100), 1);
  const energies = Array.from({ length: Math.floor(samples.length / frame) }, (_, i) => {
    let sum = 0;
    for (let j = i * frame; j < (i + 1) * frame; j++) sum += samples[j]! ** 2;
    return Math.sqrt(sum / frame);
  });
  // 45 dB under the loudest frame.
  const threshold = Math.max(energies.reduce((most, energy) => Math.max(most, energy), 0) / 10 ** (45 / 20), 1);
  const heard = (energy: number) => energy > threshold;
  const first = energies.findIndex(heard);
  if (first < 0) return samples;
  const kept = 4; // 40 ms
  const result = samples.slice(Math.max(first - kept, 0) * frame, (energies.findLastIndex(heard) + 1 + kept) * frame);
  const fade = Math.min(Math.round(0.008 * sampleRate), Math.floor(result.length / 2));
  for (let i = 0; i < fade; i++) {
    result[i] = Math.round((result[i]! * i) / fade);
    result[result.length - 1 - i] = Math.round((result[result.length - 1 - i]! * i) / fade);
  }
  return result;
}

function levelled(samples: Int16Array, sampleRate: number): Int16Array {
  const measured = loudness(samples, sampleRate);
  if (!Number.isFinite(measured)) return samples;
  const gain = 10 ** ((LOUDNESS - measured) / 20);
  return samples.map((sample) => {
    const value = (sample / 32768) * gain;
    const size = Math.abs(value);
    return Math.round(32767 * (size <= KNEE ? value : Math.sign(value) * (KNEE + (1 - KNEE) * Math.tanh((size - KNEE) / (1 - KNEE)))));
  });
}
