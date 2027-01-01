import type { Decoder, Progress, Speed } from "./ports.ts";

/** Work whose time grows with the words. What does it is named, since another model would take another time. */
export type Work = { by: string; /** How long a word takes until it has been measured here, in milliseconds. */ usual: number };

/** Measured on a laptop with 8 cores: saying and checking 2,579 words took 1,345 seconds, aligning them 438 and translating them about 300. */
export const USUAL = { narrating: { small: 520, full: 1560 } satisfies Record<Decoder, number>, aligning: 170, translating: 120 };

/** How many words the usual time counts as, so that a first short chapter, which mostly waits for the models, does not decide. */
const TRUST = 500;
/** About how many words are remembered, so that what is measured follows the laptop as it is now. */
const REMEMBERED = 20_000;

/** Bytes for each word, rounded up: what is said is kept as WAV, some of it more than once, and so is the audio of each finished chapter. A package is copied to be replaced. */
export const ROOM = { passages: 45_000, packages: 4_000 };

/** Knows how long things take on this computer. */
export async function stopwatch(progress: Progress) {
  const speeds = await progress.loadSpeeds();
  return {
    /** In milliseconds. */
    estimate: (left: [Work, words: number][]): number =>
      left.reduce((sum, [{ by, usual }, words]) => {
        const { ms, words: measured } = speeds[by] ?? { ms: 0, words: 0 };
        return sum + (words * (ms + TRUST * usual)) / (measured + TRUST);
      }, 0),
    async took({ by }: Work, { ms, words }: Speed): Promise<void> {
      if (!words) return;
      const before = speeds[by] ?? { ms: 0, words: 0 };
      const kept = Math.min(1, REMEMBERED / (before.words + words));
      speeds[by] = { ms: (before.ms + ms) * kept, words: (before.words + words) * kept };
      await progress.saveSpeeds(speeds);
    },
  };
}
