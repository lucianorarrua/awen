import type { ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { rmSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { allThere } from "../files.ts";
import type { Environment } from "../opus.ts";
import { Refusal, type Aligner, type ToAlign, type WordTimes } from "../ports.ts";
import { startModel } from "../server.ts";
import { wav } from "../wav.ts";
import { layout } from "./layout.ts";
import { FUSEALIGN, WEIGHTS } from "./release.ts";

const MODEL = createHash("sha256")
  .update(JSON.stringify([FUSEALIGN.commit, ...FUSEALIGN.files.map(({ sha256 }) => sha256)]))
  .digest("hex");

/** FuseAlign, run by its own program, which `setup` builds. It starts for each list of clips and ends with it. */
export function fusealign(dataFolder: string, env: Environment): Aligner {
  const paths = layout(dataFolder);
  const weights = join(paths.models, WEIGHTS);
  let child: ChildProcess | undefined;
  const clear = () => rmSync(paths.exchange, { recursive: true, force: true });

  return {
    id: `fusealign ${MODEL.slice(0, 12)}`,
    async check() {
      if (!(await allThere([paths.program, weights]))) throw new Refusal("The aligner, which finds each word in the audio, is not set up. Run: awen setup");
    },
    async align(clips) {
      const [asked, answered] = [join(paths.exchange, "clips.jsonl"), join(paths.exchange, "words.jsonl")];
      try {
        await mkdir(paths.exchange, { recursive: true });
        const rows: string[] = [];
        for (const [i, { samples, sampleRate, tokens }] of clips.entries()) {
          const audio = join(paths.exchange, `${i}.wav`);
          await writeFile(audio, wav(samples, sampleRate));
          rows.push(JSON.stringify({ clip_id: `${i}`, audio, tokens }));
        }
        await writeFile(asked, `${rows.join("\n")}\n`);
        // Half the threads of the laptop, which are its cores, as the other models use.
        const threads = Math.max(Math.floor(availableParallelism() / 2), 1);
        child = startModel(paths.program, ["-m", weights, "-d", "cpu", "-t", `${threads}`, "--batch", asked, "-o", answered], env, paths.log);
        // How it exits says little: it is 1 also when a single clip failed. What counts is whether every answer is there.
        await once(child, "close").catch(() => {});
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

/** What the program answered for each clip: a line with its words, or with an error. */
function timesIn(answer: string, clips: ToAlign[], log: string): (WordTimes | undefined)[] {
  const rows = new Map<unknown, unknown>();
  for (const line of answer.split("\n").filter(Boolean)) {
    try {
      const { clip_id, error, words } = JSON.parse(line);
      rows.set(clip_id, error === undefined ? words : null);
    } catch {
      // A line cut in the middle is one that is not there.
    }
  }
  return clips.map(({ tokens }, i) => {
    const words = rows.get(`${i}`);
    if (words === null) return undefined;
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
