import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BACKBONE, DECODER_FILES, VOICES, voiceCodes } from "../src/zonos3/release.ts";
import { layout } from "../src/zonos3/layout.ts";

/**
 * Answers as the real server did when it was tried, with a tone in place of speech: WAV, one channel, 44.1 kHz, with
 * silence before and after. Longer texts last longer and each is louder or quieter, as with the model.
 */
const SERVER = `#!${process.execPath}
const { appendFileSync, existsSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const args = process.argv.slice(2);
const folder = join(__dirname, "..");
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
    const endless = existsSync(join(folder, "endless")) ? Number(readFileSync(join(folder, "endless"), "utf8")) : Infinity;
    // The file says above how many characters it never ends: the real one gives what it has when it gets to 2000 frames of 2940 samples, without the last nine.
    const loud = asked.text.length > endless ? 1991 * 2940 - 2 * quiet : Math.round(rate * 0.07 * asked.text.length);
    const volume = 1000 + 5000 * (asked.text.length % 3);
    const samples = new Int16Array(loud + 2 * quiet);
    for (let i = 0; i < loud; i++) samples[quiet + i] = Math.round(volume * Math.sin((2 * Math.PI * 440 * i) / rate));
    response.end(wav(samples));
  });
}).listen(Number(args[args.indexOf("--port") + 1]), "127.0.0.1");
`;

/** A table of two rows of ten 32-bit integers, as NumPy writes it. */
function codes(): Buffer {
  const header = "{'descr': '<i4', 'fortran_order': False, 'shape': (2, 10), }".padEnd(117) + "\n";
  const start = Buffer.from("\x93NUMPY\x01\x00\x00\x00", "latin1");
  start.writeUInt16LE(header.length, 8);
  return Buffer.concat([start, Buffer.from(header), Buffer.from(Int32Array.from({ length: 20 }, (_, i) => i).buffer)]);
}

/** Puts in a data folder what `setup` would, with the server above and empty weights. */
export async function installVoice(data: string, { fullDecoder = false } = {}): Promise<void> {
  const paths = layout(data);
  await mkdir(join(paths.models, "voices", "English"), { recursive: true });
  await mkdir(paths.build, { recursive: true });
  await mkdir(join(paths.alignmentHeads, ".."), { recursive: true });
  await writeFile(paths.alignmentHeads, "{}");
  await writeFile(paths.server, SERVER, { mode: 0o755 });
  for (const file of [BACKBONE, DECODER_FILES.small, ...(fullDecoder ? [DECODER_FILES.full] : [])]) await writeFile(join(paths.models, file), "");
  for (const { file } of VOICES) await writeFile(join(paths.models, voiceCodes(file)), codes());
}

export type Request = { args?: string[]; text: string; seed: number; decoder: string; speaker_reference_codes: number[][] };

/** What the server was started with and asked, in order. */
export async function requests(data: string): Promise<{ starts: string[][]; asked: Request[] }> {
  const text = await readFile(join(layout(data).folder, "requests.jsonl"), "utf8").catch(() => "");
  const lines: Request[] = text.split("\n").filter(Boolean).map((line) => JSON.parse(line));
  return { starts: lines.flatMap(({ args }) => (args ? [args] : [])), asked: lines.filter(({ args }) => !args) };
}
