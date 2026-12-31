import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { loudness } from "../src/loudness.ts";
import { estimator } from "../src/progress-line.ts";
import { layout } from "../src/zonos3/layout.ts";
import { installVoice, requests } from "./fake-voice.ts";
import { epub, type EpubOptions } from "./make-epub.ts";
import { listen, openPackage } from "./packages.ts";
import { run, save, tempFolder, type Options, type Result } from "./run.ts";

const [ENTER, DOWN, ESCAPE] = ["\r", "\x1b[B", "\x1b"];
const book: EpubOptions = {
  pages: {
    "1.xhtml": "<h1>One</h1><p>Alice sat down by the river. She was very tired of it.</p>",
    "2.xhtml": "<h1>Two</h1><p>She slept until the evening came.</p>",
  },
  contents: ["One", "Two"].map((title, i) => `<li><a href="${i + 1}.xhtml">${title}</a></li>`).join(""),
};

type Ready = { file: string; data: string; output: string; narrator(args: string[], options?: Options): Promise<Result>; generate(args: string[]): Promise<Result> };

/** An inspected book with the voice set up. */
async function ready(content: EpubOptions = book, voice?: { fullDecoder: boolean }): Promise<Ready> {
  const file = await save(epub(content));
  const { data } = await run(["inspect", file], { keys: [ENTER] });
  await installVoice(data, voice);
  const output = join(await tempFolder(), "out.awen");
  return {
    file,
    data,
    output,
    narrator: (args, options = {}) => run(["narrator", file, ...args], { data, ...options }),
    generate: (args) => run(["generate", file, "--translate-to", "es", "--output", output, ...args], { data }),
  };
}

const samplesOf = async (data: string): Promise<string> => {
  const [fingerprint] = await readdir(join(data, "books"));
  return join(data, "books", fingerprint!, "samples");
};

async function decoded(audio: Buffer): Promise<Int16Array> {
  const path = join(await tempFolder(), "audio");
  await writeFile(path, audio);
  const { stdout } = await promisify(execFile)("ffmpeg", ["-v", "error", "-i", path, "-f", "s16le", "-ar", "48000", "-ac", "1", "-"], { encoding: "buffer", maxBuffer: 1e8 });
  return new Int16Array(new Uint8Array(stdout).buffer);
}

test("makes samples of about half a minute with the suggested voices, and keeps the one chosen", async () => {
  const long = { pages: { "1.xhtml": `<p>${"Alice was beginning to get very tired of sitting by her sister. ".repeat(30)}</p>` } };
  const { data, narrator, generate } = await ready(long);
  const refused = await generate(["--chapters", "1"]);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /^Choose the Narrator first, with: awen narrator /);

  const result = await narrator([], { keys: [DOWN, ENTER] });
  assert.equal(result.err, "");
  assert.match(result.out, /Savannah, American woman \(suggested for nonfiction\)/);
  assert.match(result.out, /Rupert, British man \(suggested for novels\)/);
  assert.match(result.out, /Rupert is the Narrator of this book\./);
  const folder = await samplesOf(data);
  assert.deepEqual((await readdir(folder)).sort(), ["Rupert", "Savannah", "Thaddeus"].flatMap((name) => [`${name}.mp3`, `${name}.txt`]));
  const { ms } = await listen(await readFile(join(folder, "Rupert.mp3")));
  assert.ok(ms > 27_000 && ms < 34_000, `${ms}`);
  assert.match(await readFile(join(folder, "Rupert.txt"), "utf8"), /^Alice was beginning/);

  const cancelled = await narrator(["--voices", "imogen"], { keys: [ESCAPE] });
  assert.equal(cancelled.code, 130);
  assert.match(cancelled.out, /Nothing changed\./);

  const listed = await narrator(["--voices", "imogen"]);
  assert.match(listed.out, /choose with --choose, such as --choose Imogen\./);
});

test("goes on into the next chapter when one is too short for a sample", async () => {
  const { data, narrator } = await ready();
  await narrator(["--voices", "rupert"]);
  assert.match(await readFile(join(await samplesOf(data), "Rupert.txt"), "utf8"), /^One .*She slept until the evening came\.\n$/);
});

test("refuses a voice, a chapter or a language that it cannot read with", async () => {
  const { data, narrator } = await ready();
  for (const [args, message] of [
    [["--choose", "nobody"], /There is no voice called "nobody"\. There are: Savannah, Rupert/],
    [["--voices", "rupert,nobody"], /There is no voice called "nobody"/],
    [["--chapter", "9"], /There is no chapter 9: the book has 2\./],
    [["--language", "fr"], /only narrate books in English/],
  ] as const) {
    const result = await narrator([...args]);
    assert.equal(result.code, 1);
    assert.match(result.err, message);
  }
  await rm(layout(data).server);
  assert.match((await narrator([])).err, /not set up.*Run: awen setup/);
});

test("narrates each sentence with the Narrator, all of them equally loud", async () => {
  const { data, output, narrator, generate } = await ready();
  await narrator(["--choose", "Thaddeus"]);
  const result = await generate(["--chapters", "1"]);
  assert.equal(result.err, "");
  assert.match(result.out, /read by Thaddeus\./);
  assert.match(result.out, /2 of 3 passages, about \d+ min left/);

  const { starts, asked } = await requests(data);
  assert.equal(starts.length, 1);
  assert.deepEqual(asked.map(({ text }) => text), ["One", "Alice sat down by the river.", "She was very tired of it."]);
  assert.deepEqual([...new Set(asked.map(({ seed, decoder, speaker_reference_codes }) => `${seed} ${decoder} ${speaker_reference_codes.length}`))], ["1 keep2_plain 2"]);

  const { index, chapters, files } = await openPackage(output);
  const samples = await decoded(files.get(index.contents[0]!.chapter!.audio)!);
  const sentences = chapters[0]!.blocks.flatMap((block) => block.sentences);
  for (const { startMs, endMs, words, text } of sentences) {
    const level = loudness(samples.subarray(startMs * 48, endMs * 48), 48_000);
    assert.ok(Math.abs(level + 20) < 1, `${text} is at ${level}`);
    assert.ok(words.every((word) => word.startMs === undefined));
  }
  // The silence that the model left around is gone, and a pause follows, longer after a paragraph.
  const [heading, first, second] = sentences as [(typeof sentences)[0], (typeof sentences)[0], (typeof sentences)[0]];
  assert.ok(Math.abs(first.endMs - first.startMs - 70 * first.text.length - 80) <= 10);
  assert.deepEqual([first.startMs - heading.endMs, second.startMs - first.endMs], [600, 300]);
});

test("continues where it stopped, without saying anything twice", async () => {
  const { data, output, narrator, generate } = await ready();
  await narrator(["--choose", "rupert"]);
  const broken = join(layout(data).folder, "broken");
  await writeFile(broken, "");
  const stopped = await generate(["--chapters", "1,2"]);
  assert.equal(stopped.code, 1);
  assert.match(stopped.err, /could not say a sentence: too long/);
  assert.deepEqual((await requests(data)).asked.map(({ text }) => text).slice(2), ["She was very tired of it."]);

  await rm(broken);
  assert.equal((await generate(["--chapters", "1,2"])).code, 0);
  const texts = (await requests(data)).asked.map(({ text }) => text);
  assert.deepEqual(texts, ["One", "Alice sat down by the river.", "She was very tired of it.", "She was very tired of it.", "Two", "She slept until the evening came."]);
  assert.equal((await openPackage(output)).chapters.length, 2);

  assert.equal((await generate(["--chapters", "1,2"])).code, 0);
  const { starts, asked } = await requests(data);
  assert.equal(asked.length, texts.length);
  assert.equal(starts.length, 2);
});

test("warns about chapters that another Narrator read", async () => {
  const { narrator, generate } = await ready();
  await narrator(["--choose", "rupert"]);
  assert.doesNotMatch((await generate(["--chapters", "1"])).out, /Warning/);
  await narrator(["--choose", "savannah"]);
  assert.match((await generate(["--chapters", "2"])).out, /Warning: chapter 1 of this book was generated with Rupert, not with Savannah\./);
  // Made again, it has nothing left to warn about.
  assert.doesNotMatch((await generate(["--chapters", "1-2"])).out, /Warning/);
});

test("reads with the small decoder unless the full one is chosen for the book or for a chapter", async () => {
  const without = await ready();
  await without.narrator(["--choose", "rupert"]);
  const refused = await without.generate(["--chapters", "1", "--decoder", "full"]);
  assert.match(refused.err, /2\.2 GB.*awen setup --full-decoder/);

  const { data, narrator, generate } = await ready(book, { fullDecoder: true });
  await narrator(["--choose", "rupert"]);
  await generate(["--chapters", "1", "--decoder", "full"]);
  await generate(["--chapters", "2"]);
  await narrator(["--choose", "rupert", "--decoder", "full"]);
  await generate(["--chapters", "2"]);
  const { starts, asked } = await requests(data);
  assert.deepEqual([...new Set(asked.map(({ decoder }) => decoder))], ["full_mr", "keep2_plain"]);
  assert.deepEqual(starts.map((args) => args.filter((arg) => arg.endsWith(".gguf") && arg.includes("zac")).map((arg) => arg.split("/").at(-1))), [["zac.gguf"], ["zac-keep2.gguf"], ["zac.gguf"]]);
});

test("keeps a narration that cannot be read, and says where it is", async () => {
  const { data, narrator } = await ready();
  await narrator(["--choose", "rupert"]);
  const [fingerprint] = await readdir(join(data, "books"));
  await writeFile(join(data, "books", fingerprint!, "narration.json"), "{}");
  assert.match((await narrator(["--choose", "rupert"])).err, /narration\.json cannot be read/);
});

test("estimates the time left from what it took to say the passages of this run", () => {
  let out = "";
  let time = 0;
  const stdout = { isTTY: false, write: (text: string) => (out += text) } as never;
  const line = estimator(["aaaaaaaaaa", "bbbbbbbbbb", "cccccccccc", "dddddddddd", "eeeeeeeeee"].map((text) => ({ text })), stdout, () => time);
  line.passage({ characters: 10, ms: undefined });
  // The first one said also waits for the model to start, so it says nothing about the rest.
  line.passage({ characters: 10, ms: 600_000 });
  assert.equal(out, "");
  line.passage({ characters: 10, ms: 90_000 });
  time += 1000;
  line.passage({ characters: 10, ms: 90_000 });
  time += 60_000;
  line.passage({ characters: 10, ms: 90_000 });
  assert.equal(out, "  3 of 5 passages, about 3 min left\n  5 of 5 passages, finishing\n");
});

test("measures loudness as the standard does", () => {
  // A full-scale sine near 1 kHz is at -3.01 LUFS.
  const sine = Int16Array.from({ length: 48_000 }, (_, i) => Math.round(32767 * Math.sin((2 * Math.PI * 997 * i) / 48_000)));
  assert.ok(Math.abs(loudness(sine, 48_000) + 3.01) < 0.05, `${loudness(sine, 48_000)}`);
  assert.equal(loudness(new Int16Array(48_000), 48_000), -Infinity);
});
