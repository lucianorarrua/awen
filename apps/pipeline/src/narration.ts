import { createHash } from "node:crypto";
import { wordsIn, type Sentence } from "./book.ts";
import { loudness } from "./loudness.ts";
import type { Decoder, Narration, NarrationModel, Progress, Saying, ToNarrate } from "./ports.ts";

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

/** Told after each passage. `ms` is how long saying it took, and is undefined when it had already been said. */
export type OnPassage = (passage: { characters: number; ms: number | undefined }) => void;

/** Reads with one voice, one passage for each sentence, and keeps what the model says so that it is only said once. */
export function narrationWith(model: NarrationModel, progress: Progress, { fingerprint, voice, decoder }: Reading, onPassage: OnPassage = () => {}): Narration {
  const { sampleRate } = model;
  return {
    sampleRate,
    async *narrate(sentences) {
      for (const { text, words, endsBlock } of sentences) {
        const how = { voice, decoder, seed: FIRST_SEED };
        const key = passageKey(model.id, text, how);
        let said = await progress.loadPassage(fingerprint, key);
        let ms: number | undefined;
        if (!said) {
          const start = performance.now();
          said = await model.say(text, how);
          ms = performance.now() - start;
          await progress.savePassage(fingerprint, key, said, sampleRate);
        }
        const speech = levelled(trimmed(said, sampleRate), sampleRate);
        const samples = new Int16Array(speech.length + Math.round((endsBlock ? BLOCK_PAUSE : SENTENCE_PAUSE) * sampleRate));
        samples.set(speech);
        // The model says nothing about where each word is.
        yield { samples, spoken: { from: 0, to: speech.length }, words: words.map(() => undefined) };
        onPassage({ characters: text.length, ms });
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
