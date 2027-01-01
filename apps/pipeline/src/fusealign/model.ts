import type { ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { appendFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { allThere } from "../files.ts";
import type { Environment } from "../opus.ts";
import { Refusal, startOf, type Aligner, type ToAlign, type WordTimes } from "../ports.ts";
import { isRunning, startModel, threads } from "../server.ts";
import { wav } from "../wav.ts";
import { layout } from "./layout.ts";
import { FUSEALIGN, WEIGHTS } from "./release.ts";

const MODEL = createHash("sha256")
  .update(JSON.stringify([FUSEALIGN.commit, ...FUSEALIGN.files.map(({ sha256 }) => sha256)]))
  .digest("hex");

/** It takes less than what it listens to, so by then it is not going to end. In milliseconds. */
const timeLimitOf = (clips: ToAlign[]): number => 5 * 60_000 + 20_000 * clips.reduce((sum, { samples, sampleRate }) => sum + samples.length / sampleRate, 0);

/** FuseAlign, run by its own program, which `setup` builds. It starts for each list of clips and ends with it. */
export function fusealign(dataFolder: string, env: Environment, limitOf = timeLimitOf): Aligner {
  const paths = layout(dataFolder);
  const weights = join(paths.models, WEIGHTS);
  let child: ChildProcess | undefined;
  // Tried again, because a program that was just killed may still be writing there.
  const remove = (folder: string) => rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  const clear = () => remove(paths.exchange);
  /** What runs that were killed could not remove. Another one may be going on now, and keeps its own. */
  const clearLeftovers = () => {
    for (const name of readdirSync(paths.folder)) {
      const [, pid] = /^run-(\d+)$/.exec(name) ?? [];
      if (pid && !isRunning(Number(pid))) remove(join(paths.folder, name));
    }
  };
  let started = false;

  return {
    id: `fusealign ${MODEL.slice(0, 12)}`,
    async check() {
      if (!(await allThere([paths.program, weights]))) throw new Refusal("The aligner, which finds each word in the audio, is not set up. Run: awen setup");
    },
    async align(clips) {
      const [asked, answered] = [join(paths.exchange, "clips.jsonl"), join(paths.exchange, "words.jsonl")];
      try {
        clearLeftovers();
        // Written at once, so that being stopped cannot leave any behind.
        mkdirSync(paths.exchange, { recursive: true });
        const rows: string[] = [];
        for (const [i, { samples, sampleRate, tokens }] of clips.entries()) {
          const audio = join(paths.exchange, `${i}.wav`);
          writeFileSync(audio, wav(samples, sampleRate));
          rows.push(JSON.stringify({ clip_id: `${i}`, audio, tokens }));
        }
        writeFileSync(asked, `${rows.join("\n")}\n`);
        child = startModel(paths.program, ["-m", weights, "-d", "cpu", "-t", `${threads()}`, "--batch", asked, "-o", answered], env, paths.log, { goOn: started });
        started = true;
        // How it exits says little: it is 1 also when a single clip failed. What counts is whether every answer is there.
        const limit = setTimeout(() => child?.kill("SIGKILL"), limitOf(clips));
        await once(child, "close").catch(() => {});
        clearTimeout(limit);
        return timesIn(await readFile(answered, "utf8").catch(() => ""), clips, paths.log);
      } finally {
        child = undefined;
        clear();
      }
    },
    close() {
      child?.kill("SIGKILL");
      clear();
    },
  };
}

/** What the program answered for each clip: a line with its words, or with an error, which goes to the log. */
function timesIn(answer: string, clips: ToAlign[], log: string): (WordTimes | undefined)[] {
  const rows = new Map<unknown, { error?: unknown; words?: unknown }>();
  for (const line of answer.split("\n").filter(Boolean)) {
    try {
      const { clip_id, ...row } = JSON.parse(line);
      rows.set(clip_id, row);
    } catch {
      // A line cut in the middle is one that is not there.
    }
  }
  return clips.map(({ tokens }, i) => {
    const { error, words } = rows.get(`${i}`) ?? {};
    if (error !== undefined) {
      // The program only says it by its number in this list.
      appendFileSync(log, `Could not align a sentence (${startOf(tokens.join(" "))}): ${error}\n`);
      return undefined;
    }
    if (words === undefined) throw new Refusal(`The aligner stopped. What it said is in ${log}. Run the same command again to continue.`);
    if (!Array.isArray(words) || words.length !== tokens.length || !words.every(isWord)) {
      throw new Refusal(`The aligner gave an answer that was not understood. What it said is in ${log}. Run the same command again to continue.`);
    }
    // The times of a word that it did not find are made up, to fill the gap.
    return words.map(({ start, end, placed }) => (placed ? { start, end } : undefined));
  });
}

type Word = { start: number; end: number; placed: boolean };
const isWord = (word: Partial<Word> | null): word is Word => Number.isFinite(word?.start) && Number.isFinite(word?.end) && typeof word?.placed === "boolean";
