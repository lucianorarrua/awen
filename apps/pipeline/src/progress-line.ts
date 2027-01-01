import type { Told } from "./narration.ts";
import type { Terminal } from "./choose.ts";

/** How often a line is written when there is no terminal to write over. */
const EVERY_MS = 30_000;

export type ProgressLine = {
  passage(told: Pick<Told, "characters" | "ms">): void;
  clear(): void;
  /** The next one said will wait for it to start again. */
  modelClosed(): void;
  /** These will not be said in this run. */
  skip(sentences: { text: string }[]): void;
};

/**
 * Says how many passages are done and how long is left, from how fast the ones of this run were said, leaving out those that wait for the model to start.
 * In a terminal it writes over its own line.
 */
export function estimator(sentences: { text: string }[], stdout: Terminal["stdout"], now = () => performance.now()): ProgressLine {
  let left = sentences.reduce((sum, { text }) => sum + text.length, 0);
  let count = sentences.length;
  let [done, characters, spent] = [0, 0, 0];
  let written = -Infinity;
  let started = false;
  const clear = () => {
    if (stdout.isTTY) stdout.write("\r\x1b[K");
  };
  return {
    clear,
    modelClosed: () => void (started = false),
    skip(sentences) {
      count -= sentences.length;
      left -= sentences.reduce((sum, { text }) => sum + text.length, 0);
    },
    passage({ characters: length, ms }) {
      done++;
      left -= length;
      // What had already been said takes no time, so it says nothing about how fast the rest will go.
      if (ms === undefined) return;
      // The first one said also waits for the model to start.
      if (!started) {
        started = true;
        return;
      }
      characters += length;
      spent += ms;
      const time = `${done} of ${count} passages, ${left ? `about ${duration((left * spent) / characters)} left` : "finishing"}`;
      if (stdout.isTTY) stdout.write(`\r\x1b[K  ${time}`);
      else if (now() - written >= EVERY_MS) {
        written = now();
        stdout.write(`  ${time}\n`);
      }
    },
  };
}

export function duration(ms: number): string {
  const minutes = Math.ceil(ms / 60_000);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
