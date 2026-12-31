import { createHash } from "node:crypto";
import { appendFileSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { allThere } from "../files.ts";
import type { Environment } from "../opus.ts";
import { Refusal, Unheard, type Transcriber } from "../ports.ts";
import { localServer } from "../server.ts";
import { wav } from "../wav.ts";
import { layout } from "./layout.ts";
import { PARAKEET, WEIGHTS } from "./release.ts";

const MODEL = createHash("sha256")
  .update(JSON.stringify([PARAKEET.commit, ...PARAKEET.files.map(({ sha256 }) => sha256)]))
  .digest("hex");

/** Hearing a sentence takes seconds, so by then it is not going to answer. */
const TIME_LIMIT = 5 * 60_000;
/** How much of an answer that is no use goes in the log, in bytes. */
const LONGEST_REPLY = 2000;

/** Parakeet, run by audio.cpp's server, which `setup` builds. The server starts with the first thing to hear. */
export function parakeet(dataFolder: string, env: Environment, timeLimit = TIME_LIMIT): Transcriber {
  const paths = layout(dataFolder);
  const weights = join(paths.models, WEIGHTS);
  const server = localServer({
    program: paths.server,
    args(port) {
      const model = { id: "asr", family: "parakeet_tdt", task: "asr", mode: "offline", path: weights };
      // Half the threads of the laptop, which are its cores, as the voice uses.
      // At once, like the clip below, so that being stopped cannot leave it behind.
      writeFileSync(paths.serverConfig, JSON.stringify({ host: "127.0.0.1", port, backend: "cpu", threads: Math.max(Math.floor(availableParallelism() / 2), 1), models: [model] }));
      return ["--config", paths.serverConfig];
    },
    ready: "/v1/models",
    env,
    log: paths.serverLog,
    name: "The transcriber",
    timeLimit,
  });

  return {
    id: `parakeet-tdt ${MODEL.slice(0, 12)}`,
    async check() {
      if (!(await allThere([paths.server, weights]))) {
        throw new Refusal("The transcriber, which checks what the voice said, is not set up. Run: awen setup");
      }
    },
    async transcribe(samples, sampleRate) {
      writeFileSync(paths.clip, wav(samples, sampleRate));
      const response = await server.post("/v1/audio/transcriptions", { model: "asr", file: paths.clip });
      const text = response.ok ? textIn(response.content) : undefined;
      if (text === undefined) {
        // The server may say nothing about it in its log, where the message sends the person.
        appendFileSync(paths.serverLog, `\nIt answered: ${response.content.toString("utf8", 0, LONGEST_REPLY)}\n`);
        throw new Unheard(response.ok ? "its answer was not understood" : "it answered with an error", paths.serverLog);
      }
      return text;
    },
    close() {
      server.stop();
      for (const file of [paths.clip, paths.serverConfig]) rmSync(file, { force: true });
    },
  };
}

function textIn(content: Buffer): string | undefined {
  try {
    const { text } = JSON.parse(content.toString("utf8"));
    return typeof text === "string" ? text : undefined;
  } catch {
    return undefined;
  }
}
