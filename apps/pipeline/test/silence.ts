import type { Narration } from "../src/ports.ts";

const SAMPLE_RATE = 24_000;
const samples = (seconds: number): number => Math.round(seconds * SAMPLE_RATE);
/** Together they come close to the 150 words a minute of an audiobook. */
const [PER_WORD, PER_CHARACTER, PAUSE] = [samples(0.05), samples(0.07), samples(0.35)];

/** Silence that lasts about as long as saying each sentence would, which is what the shared sample has for audio. */
export const silence: Narration = {
  sampleRate: SAMPLE_RATE,
  async *narrate(sentences) {
    for (const { words } of sentences) {
      let end = 0;
      const said = words.map(({ from, to }) => ({ from: end, to: (end += PER_WORD + PER_CHARACTER * (to - from)) }));
      yield { samples: new Int16Array(end + PAUSE), spoken: { from: 0, to: end }, words: said };
    }
  },
};
