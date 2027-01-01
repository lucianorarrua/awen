import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BACKBONE, DECODER_FILES, VOICES, voiceCodes } from "../src/zonos3/release.ts";
import { layout } from "../src/zonos3/layout.ts";
import { layout as transcriber } from "../src/parakeet/layout.ts";
import { layout as aligner } from "../src/fusealign/layout.ts";
import { WEIGHTS as ALIGNER_WEIGHTS } from "../src/fusealign/release.ts";
import { WEIGHTS } from "../src/parakeet/release.ts";

/**
 * Answers as the real server did when it was tried, with a tone in place of speech: WAV, one channel, 44.1 kHz, with
 * silence before and after. Longer texts last longer and each is louder or quieter, as with the model. A file called `crash`
 * makes it stop, only the first time when it says "once", and it never answers for the text that one called `hang` has.
 */
const SERVER = `#!${process.execPath}
const { appendFileSync, existsSync, readFileSync, rmSync } = require("node:fs");
const { join } = require("node:path");
const args = process.argv.slice(2);
const folder = join(__dirname, "..");
const holds = (name) => (existsSync(join(folder, name)) ? readFileSync(join(folder, name), "utf8") : undefined);
const note = (value) => appendFileSync(join(folder, "requests.jsonl"), JSON.stringify(value) + "\\n");
note({ args });
const rate = 44100;
function wav(samples) {
  const data = Buffer.from(samples.buffer);
  const header = Buffer.from("RIFF....WAVEfmt ....................data....");
  header.writeUInt32LE(36 + data.length, 4);
  [[16, 16, 4], [20, 1, 2], [22, 1, 2], [24, rate, 4], [28, rate * 2, 4], [32, 2, 2], [34, 16, 2]].forEach(([at, value, size]) => header.writeUIntLE(value, at, size));
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}
require("node:http").createServer((request, response) => {
  if (request.url === "/v2/capabilities") return response.end("{}");
  let body = "";
  request.on("data", (chunk) => (body += chunk));
  request.on("end", () => {
    const asked = JSON.parse(body);
    note(asked);
    if (existsSync(join(folder, "broken")) && asked.text.includes("She")) {
      response.writeHead(400);
      return response.end("too long");
    }
    const quiet = rate / 2;
    if (holds("hang") === asked.text) return;
    if (holds("crash") !== undefined) {
      if (holds("crash") === "once") rmSync(join(folder, "crash"));
      process.exit(1);
    }
    const [most, seeds = Infinity] = existsSync(join(folder, "endless")) ? readFileSync(join(folder, "endless"), "utf8").split(" ").map(Number) : [Infinity];
    const endless = asked.seed <= seeds ? most : Infinity;
    // The file says above how many characters it never ends, and up to which seed when it is not with all: the real one gives what it has when it gets to 2000 frames of 2940 samples, without the last nine.
    const loud = asked.text.length > endless ? 1991 * 2940 - 2 * quiet : Math.round(rate * 0.07 * asked.text.length);
    const volume = 1000 + 5000 * (asked.text.length % 3);
    const samples = new Int16Array(loud + 2 * quiet);
    for (let i = 0; i < loud; i++) samples[quiet + i] = Math.round(volume * Math.sin((2 * Math.PI * 440 * i) / rate));
    response.end(wav(samples));
  });
}).listen(Number(args[args.indexOf("--port") + 1]), "127.0.0.1");
`;

/**
 * Answers as the real transcriber did when it was tried: JSON with what was heard. It hears the last sentence that the
 * voice above was asked for, as written unless `heard.json` says what each seed of it sounds like. A file called
 * `fault` makes it fail in one of the ways of `Fault`.
 */
const TRANSCRIBER = `#!${process.execPath}
const { appendFileSync, readFileSync, existsSync, rmSync } = require("node:fs");
const { join } = require("node:path");
const folder = join(__dirname, "..", "..");
const voice = join(folder, "..", "zonos3");
const lines = (path) => (existsSync(path) ? readFileSync(path, "utf8").split("\\n").filter(Boolean).map((line) => JSON.parse(line)) : []);
const { port, models } = JSON.parse(readFileSync(process.argv[process.argv.indexOf("--config") + 1]));
require("node:http").createServer((request, response) => {
  if (request.url === "/v1/models") return response.end("{}");
  let body = "";
  request.on("data", (chunk) => (body += chunk));
  request.on("end", () => {
    const fault = existsSync(join(folder, "fault")) ? readFileSync(join(folder, "fault"), "utf8") : "";
    if (fault === "crash once") rmSync(join(folder, "fault"));
    if (fault.startsWith("crash")) process.exit(1);
    if (fault === "silence") return;
    if (fault === "nonsense") return response.end(JSON.stringify({ words: [], more: "a".repeat(5000) }));
    if (fault === "error") {
      response.writeHead(500);
      return response.end("out of memory");
    }
    const { model, file } = JSON.parse(body);
    const sound = readFileSync(file);
    const found = lines(join(voice, "requests.jsonl")).filter((one) => one.text !== undefined);
    // The take it listens to is told by its length, which the fake voice makes depend on the text. A long one was said in pieces.
    const seconds = (sound.length - 44) / 2 / 44100;
    const saying = (count) => found.map((_, i) => found.slice(i, i + count)).findLast((pieces) => Math.abs(seconds - 0.6 - pieces.reduce((sum, { text }) => sum + 0.07 * text.length + 0.08, 0)) < 0.02);
    const pieces = saying(1) ?? saying(2);
    const asked = { text: pieces.map(({ text }) => text).join(" "), seed: pieces[0].seed };
    appendFileSync(join(folder, "heard.jsonl"), JSON.stringify({ model, path: models[0].path, text: asked.text, seed: asked.seed }) + "\\n");
    const script = existsSync(join(folder, "heard.json")) ? JSON.parse(readFileSync(join(folder, "heard.json"))) : {};
    response.end(JSON.stringify({ text: script[asked.text]?.[asked.seed - 1] ?? asked.text }));
  });
}).listen(port, "127.0.0.1");
`;

/** What the fake transcriber should hear for each seed of a sentence. Those not given are heard as written. */
export const mishear = (data: string, script: Record<string, string[]>): Promise<void> => writeFile(join(transcriber(data).folder, "heard.json"), JSON.stringify(script));

/** It stops, never answers, answers something else, or says that it failed. */
export type Fault = "crash" | "crash once" | "silence" | "nonsense" | "error";
export const breakTranscriber = (data: string, fault: Fault): Promise<void> => writeFile(join(transcriber(data).folder, "fault"), fault);

/** What the transcriber was asked to listen to, in order. */
export async function listened(data: string): Promise<{ text: string; seed: number }[]> {
  const text = await readFile(join(transcriber(data).folder, "heard.jsonl"), "utf8").catch(() => "");
  return text.split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

/**
 * Answers as the real aligner did when it was tried: a line for each clip with every word, in seconds, and exit code 1
 * when a clip fails, which has an `error` instead. It gives every word the same time, and the clip whose first word is in
 * `fails` fails. Words in `unplaced` get the time the real one makes up for them. A file called `fault` makes it stop,
 * leave out a clip, answer something else, or never end.
 */
const ALIGNER = `#!${process.execPath}
const { appendFileSync, existsSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const folder = join(__dirname, "..");
const args = process.argv.slice(2);
const after = (name) => args[args.indexOf(name) + 1];
const script = existsSync(join(folder, "script.json")) ? JSON.parse(readFileSync(join(folder, "script.json"))) : {};
console.error("fusealign-cli: on CPU");
if (script.once) writeFileSync(join(folder, "script.json"), "{}");
if (script.fault === "crash") process.exit(1);
if (script.fault === "silence") return console.error("as process " + process.pid), setInterval(() => {}, 1000);
const rows = readFileSync(after("--batch"), "utf8").split("\\n").filter(Boolean).map((line) => JSON.parse(line));
appendFileSync(join(folder, "aligned.jsonl"), JSON.stringify({ args, tokens: rows.map(({ tokens }) => tokens) }) + "\\n");
let failed = false;
const answers = rows.map(({ clip_id, audio, tokens }) => {
  const sound = readFileSync(audio);
  if (tokens.some((token) => !token || /\\s/.test(token))) throw new Error("tokens must be non-empty strings without whitespace");
  if (tokens[0] === script.fails) {
    failed = true;
    return { clip_id, error: "out of memory" };
  }
  const each = (sound.length - 44) / 2 / sound.readUInt32LE(24) / tokens.length;
  const words = tokens.map((word, i) => ({ end: (i + 1) * each, placed: word !== script.unplaced, presence: word === script.unplaced ? 0.01 : 0.99, start: i * each, word }));
  return { clip_id, words: script.fault === "nonsense" ? words.slice(1) : words };
});
if (script.fault === "short") answers.pop();
writeFileSync(after("-o"), answers.map((answer) => JSON.stringify(answer) + "\\n").join(""));
process.exit(failed ? 1 : 0);
`;

/** How the fake aligner behaves. */
export type AlignerScript = { fails?: string; unplaced?: string; fault?: "crash" | "silence" | "nonsense" | "short"; /** Only the first time it is run. */ once?: boolean };
export const scriptAligner = (data: string, script: AlignerScript): Promise<void> => writeFile(join(aligner(data).folder, "script.json"), JSON.stringify(script));

/** What the aligner was run with each time. */
export async function alignments(data: string): Promise<{ args: string[]; tokens: string[][] }[]> {
  const text = await readFile(join(aligner(data).folder, "aligned.jsonl"), "utf8").catch(() => "");
  return text.split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

/** A table of two rows of ten 32-bit integers, as NumPy writes it. */
function codes(): Buffer {
  const header = "{'descr': '<i4', 'fortran_order': False, 'shape': (2, 10), }".padEnd(117) + "\n";
  const start = Buffer.from("\x93NUMPY\x01\x00\x00\x00", "latin1");
  start.writeUInt16LE(header.length, 8);
  return Buffer.concat([start, Buffer.from(header), Buffer.from(Int32Array.from({ length: 20 }, (_, i) => i).buffer)]);
}

/** Puts in a data folder what `setup` would, with the programs above and empty weights. */
export async function installVoice(data: string, { fullDecoder = false } = {}): Promise<void> {
  const paths = layout(data);
  await mkdir(join(paths.models, "voices", "English"), { recursive: true });
  await mkdir(paths.build, { recursive: true });
  await mkdir(join(paths.alignmentHeads, ".."), { recursive: true });
  await writeFile(paths.alignmentHeads, "{}");
  await writeFile(paths.server, SERVER, { mode: 0o755 });
  for (const file of [BACKBONE, DECODER_FILES.small, ...(fullDecoder ? [DECODER_FILES.full] : [])]) await writeFile(join(paths.models, file), "");
  for (const { file } of VOICES) await writeFile(join(paths.models, voiceCodes(file)), codes());
  const hearing = transcriber(data);
  await mkdir(join(hearing.server, ".."), { recursive: true });
  await mkdir(join(hearing.models, WEIGHTS, ".."), { recursive: true });
  await writeFile(hearing.server, TRANSCRIBER, { mode: 0o755 });
  await writeFile(join(hearing.models, WEIGHTS), "");
  const placing = aligner(data);
  await mkdir(placing.build, { recursive: true });
  await mkdir(placing.models, { recursive: true });
  await writeFile(placing.program, ALIGNER, { mode: 0o755 });
  await writeFile(join(placing.models, ALIGNER_WEIGHTS), "");
}

export type Request = { args?: string[]; text: string; seed: number; decoder: string; speaker_reference_codes: number[][] };

/** What the server was started with and asked, in order. */
export async function requests(data: string): Promise<{ starts: string[][]; asked: Request[] }> {
  const text = await readFile(join(layout(data).folder, "requests.jsonl"), "utf8").catch(() => "");
  const lines: Request[] = text.split("\n").filter(Boolean).map((line) => JSON.parse(line));
  return { starts: lines.flatMap(({ args }) => (args ? [args] : [])), asked: lines.filter(({ args }) => !args) };
}
