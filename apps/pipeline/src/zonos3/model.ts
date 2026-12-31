import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { closeSync, openSync } from "node:fs";
import { access, readFile } from "node:fs/promises";
import { request } from "node:http";
import { createServer, type AddressInfo } from "node:net";
import { setPriority } from "node:os";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import { Refusal, type Decoder, type NarrationModel, type Saying } from "../ports.ts";
import { trimmed } from "../narration.ts";
import type { Environment } from "../opus.ts";
import { readWav } from "../wav.ts";
import { layout } from "./layout.ts";
import { BACKBONE, DECODER_FILES, RELEASE, VOICES, voiceCodes } from "./release.ts";

const SAMPLE_RATE = 44_100;
/** The server stops at 2000 frames, a bit under 133 seconds, and gives what it has as if it were whole. */
const LONGEST_SECONDS = 130;
/** How many characters are said at once, which is about 70 seconds and leaves room for a slow voice. */
const LONGEST_TEXT = 1000;
/** A text this short that is still cut is not too long: the model does not stop. */
const SHORTEST_CUT = 100;
/** What the server takes as orders (pauses, pronunciations) instead of text. */
const CONTROL_MARKS = /[\uE000-\uE00A]/g;
/** What the server calls each decoder. */
const DECODER_IDS = { small: "keep2_plain", full: "full_mr" } as const;

/** The source of the server and the weights that make the sound: a change to any can change how a passage sounds. */
const MODEL = createHash("sha256")
  .update(JSON.stringify([RELEASE.commit, ...RELEASE.files.filter(({ path }) => path.endsWith(".gguf")).map(({ sha256 }) => sha256)]))
  .digest("hex");

/** ZONOS3-Mini, run by its own server, which `setup` builds. The server starts with the first thing to say. */
export function zonos3(dataFolder: string, env: Environment): NarrationModel {
  const paths = layout(dataFolder);
  const decoders = new Set<Decoder>();
  let server: Promise<string> | undefined;
  let child: ChildProcess | undefined;

  async function start(): Promise<string> {
    const port = await freePort();
    const log = openSync(paths.serverLog, "w");
    const args = [
      join(paths.models, BACKBONE),
      ...[...decoders].flatMap((decoder) => ["--zac", join(paths.models, DECODER_FILES[decoder])]),
      ...["--laci-heads", `en_us=${paths.alignmentHeads}`, "--host", "127.0.0.1", "--port", `${port}`],
    ];
    // Waiting threads sleep instead of spinning, which leaves the laptop usable.
    child = spawn(paths.server, args, { env: { OMP_WAIT_POLICY: "passive", ...env }, stdio: ["ignore", log, log] });
    closeSync(log);
    let failed: Error | undefined;
    child.on("error", (error) => (failed = error));
    await Promise.race([once(child, "spawn"), once(child, "error")]).catch(() => {});
    if (child.pid) setPriority(child.pid, 10);
    const url = `http://127.0.0.1:${port}`;
    for (const started = Date.now(); Date.now() - started < 180_000; await sleep(50)) {
      if (failed || child.exitCode !== null || child.signalCode !== null) break;
      if (await fetch(`${url}/v2/capabilities`).then((response) => response.ok, () => false)) return url;
    }
    throw new Refusal(`The voice model did not start. What it said is in ${paths.serverLog}.`);
  }

  return {
    id: `zonos3-mini ${MODEL.slice(0, 12)}`,
    sampleRate: SAMPLE_RATE,
    voices: VOICES.map(({ name, description, suggestedFor }) => ({ name, description, suggestedFor })),
    async check(language, decoder) {
      if (!/^en(-|$)/i.test(language)) throw new Refusal(`awen can only narrate books in English for now, and this one is in ${language}.`);
      const needed = [paths.server, paths.alignmentHeads, ...[BACKBONE, DECODER_FILES.small, ...VOICES.map(({ file }) => voiceCodes(file))].map((file) => join(paths.models, file))];
      if (!(await allThere(needed))) throw new Refusal("The voice model is not set up, or not all of it is there. Run: awen setup");
      if (decoder === "full" && !(await allThere([join(paths.models, DECODER_FILES.full)]))) {
        throw new Refusal("The full decoder is not set up. It is a download of 2.2 GB. To get it, run: awen setup --full-decoder");
      }
      decoders.add(decoder);
    },
    async say(text: string, { voice, decoder, seed }: Saying) {
      const { file } = VOICES.find(({ name }) => name === voice)!;
      const codes = readCodes(await readFile(join(paths.models, voiceCodes(file))));
      decoders.add(decoder);
      const failed = (why: string) => new Refusal(`The voice model could not say a sentence: ${why} (it starts with "${[...text].slice(0, 60).join("")}")`);
      /** Undefined when it was cut before the end. */
      const ask = async (piece: string): Promise<Int16Array | undefined> => {
        const url = await (server ??= start());
        const body = { text: piece, seed, decoder: DECODER_IDS[decoder], language: "en_us", laci: true, speaker_mode: "reference", speaker_reference_codes: codes, stream: false, format: "wav" };
        const response = await post(`${url}/v2/generate`, body).catch(() => undefined);
        if (!response) throw new Refusal(`The voice model stopped. What it said is in ${paths.serverLog}. Run the same command again to continue.`);
        const sound = response.ok ? readWav(response.content) : undefined;
        if (!sound || sound.sampleRate !== SAMPLE_RATE || !sound.samples.length) {
          const why = response.ok ? "it did not answer with audio" : response.content.toString("utf8").slice(0, 500);
          throw failed(why);
        }
        return sound.samples.length < LONGEST_SECONDS * SAMPLE_RATE ? sound.samples : undefined;
      };
      const said: Int16Array[] = [];
      const sayAll = async (pieces: string[]): Promise<void> => {
        for (const piece of pieces) {
          const samples = await ask(piece);
          if (samples) said.push(samples);
          else if (piece.length <= SHORTEST_CUT) throw failed("it went on until it was cut");
          // Some texts take longer than prose of the same length, such as a list of numbers.
          else await sayAll(piecesOf(piece, Math.ceil(piece.length / 2)));
        }
      };

      await sayAll(piecesOf(text.replace(CONTROL_MARKS, " "), LONGEST_TEXT));
      // Nothing to say aloud, which the server would refuse.
      if (!said.length) return new Int16Array(SAMPLE_RATE / 10);
      if (said.length === 1) return said[0]!;
      // Each one comes with silence around it, which would be a hole where they join.
      const parts = said.map((samples) => trimmed(samples, SAMPLE_RATE));
      const joined = new Int16Array(parts.reduce((sum, { length }) => sum + length, 0));
      let at = 0;
      for (const samples of parts) {
        joined.set(samples, at);
        at += samples.length;
      }
      return joined;
    },
    close() {
      child?.kill("SIGKILL");
      child = undefined;
      server = undefined;
    },
  };
}

/** A text in pieces of up to `longest`, cut at punctuation, or else between words, or else anywhere. */
function piecesOf(text: string, longest: number): string[] {
  const pieces: string[] = [];
  let from = 0;
  while (text.length - from > longest) {
    const next = text.slice(from, from + longest + 1);
    // Not at a full stop, which inside a sentence belongs to an abbreviation. One too near the start would leave a very short piece.
    const stops = [...next.matchAll(/[,;:!?…]["'”’»)\]]*(?=\s)|[—–](?=.)/gu)].map((match) => match.index + match[0].length);
    let length = stops.findLast((end) => end >= longest / 2) ?? next.lastIndexOf(" ");
    if (length <= 0) length = /[\uD800-\uDBFF]/.test(next[longest - 1]!) ? longest - 1 : longest;
    pieces.push(next.slice(0, length));
    from += length;
  }
  pieces.push(text.slice(from));
  return pieces.map((piece) => piece.trim()).filter((piece) => /[\p{L}\p{N}]/u.test(piece));
}

/** Waits however long it takes, which `fetch` does not: a long sentence with the full decoder is minutes of work. */
function post(url: string, body: unknown): Promise<{ ok: boolean; content: Buffer }> {
  return new Promise((resolve, reject) => {
    const sent = request(url, { method: "POST", headers: { "content-type": "application/json" } }, (answer) => {
      buffer(answer).then((content) => resolve({ ok: answer.statusCode === 200, content }), reject);
    });
    sent.on("error", reject);
    sent.end(JSON.stringify(body));
  });
}

const allThere = (files: string[]): Promise<boolean> => Promise.all(files.map((file) => access(file))).then(() => true, () => false);

async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  return port;
}

/** A voice's reference codes: a NumPy file with a table of 32-bit integers, as the model publishes them. */
function readCodes(file: Buffer): number[][] {
  const headerEnd = 10 + file.readUInt16LE(8);
  const header = file.toString("latin1", 10, headerEnd);
  const [, rows, columns] = /'shape': \((\d+), (\d+)\)/.exec(header) ?? [];
  if (!header.includes("'<i4'") || !header.includes("False") || !rows) throw new Refusal("A voice of the model is damaged. Run: awen setup");
  return Array.from({ length: Number(rows) }, (_, row) => Array.from({ length: Number(columns) }, (_, column) => file.readInt32LE(headerEnd + 4 * (row * Number(columns) + column))));
}
