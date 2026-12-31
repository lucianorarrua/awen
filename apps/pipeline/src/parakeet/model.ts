import { createHash } from "node:crypto";
import { access, rm, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import type { Environment } from "../opus.ts";
import { Refusal, type Transcriber } from "../ports.ts";
import { localServer } from "../server.ts";
import { wav } from "../wav.ts";
import { layout } from "./layout.ts";
import { PARAKEET, WEIGHTS } from "./release.ts";

const MODEL = createHash("sha256")
  .update(JSON.stringify([PARAKEET.commit, ...PARAKEET.files.map(({ sha256 }) => sha256)]))
  .digest("hex");

/** Parakeet, run by audio.cpp's server, which `setup` builds. The server starts with the first thing to hear. */
export function parakeet(dataFolder: string, env: Environment): Transcriber {
  const paths = layout(dataFolder);
  const weights = join(paths.models, WEIGHTS);
  /** What the server is asked to read. */
  const clip = join(paths.folder, `passage-${process.pid}.wav`);
  const server = localServer({
    program: paths.server,
    async args(port) {
      const model = { id: "asr", family: "parakeet_tdt", task: "asr", mode: "offline", path: weights };
      // Half the threads of the laptop, which are its cores, as the voice uses.
      await writeFile(paths.serverConfig, JSON.stringify({ host: "127.0.0.1", port, backend: "cpu", threads: Math.max(Math.floor(availableParallelism() / 2), 1), models: [model] }));
      return ["--config", paths.serverConfig];
    },
    ready: "/v1/models",
    env,
    log: paths.serverLog,
    name: "The transcriber",
  });

  return {
    id: `parakeet-tdt ${MODEL.slice(0, 12)}`,
    async check() {
      if (!(await Promise.all([paths.server, weights].map((file) => access(file))).then(() => true, () => false))) {
        throw new Refusal("The transcriber, which checks what the voice said, is not set up. Run: awen setup");
      }
    },
    async transcribe(samples, sampleRate) {
      await writeFile(clip, wav(samples, sampleRate));
      const response = await server.post("/v1/audio/transcriptions", { model: "asr", file: clip });
      const text = response.ok ? textIn(response.content) : undefined;
      if (text === undefined) throw new Refusal(`The transcriber could not hear a sentence: ${response.content.toString("utf8").slice(0, 500)}`);
      return text;
    },
    async close() {
      server.stop();
      await rm(clip, { force: true });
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
