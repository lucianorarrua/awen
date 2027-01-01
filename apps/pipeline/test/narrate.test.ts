import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { loudness } from "../src/loudness.ts";
import { estimator } from "../src/progress-line.ts";
import { layout } from "../src/zonos3/layout.ts";
import { zonos3 } from "../src/zonos3/model.ts";
import { parakeet } from "../src/parakeet/model.ts";
import { breakTranscriber, installVoice, listened, mishear, requests } from "./fake-voice.ts";
import { layout as transcriber } from "../src/parakeet/layout.ts";
import { epub, type EpubOptions } from "./make-epub.ts";
import { listen, openPackage } from "./packages.ts";
import { run, save, tempFolder, withClaude, type Options, type Result } from "./run.ts";

const CLI = new URL("../src/cli.ts", import.meta.url).pathname;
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
  assert.ok(ms > 21_000 && ms < 27_000, `${ms}`);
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
  for (const { startMs, endMs, text } of sentences) {
    const level = loudness(samples.subarray(startMs * 48, endMs * 48), 48_000);
    assert.ok(Math.abs(level + 20) < 1, `${text} is at ${level}`);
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
  assert.match(stopped.err, /could not say a sentence: too long \(it starts with "She was very tired of it\."\)/);
  assert.deepEqual((await requests(data)).asked.map(({ text }) => text).slice(2), ["She was very tired of it.", "Two", "She slept until the evening came."]);

  await rm(broken);
  assert.equal((await generate(["--chapters", "1,2"])).code, 0);
  const texts = (await requests(data)).asked.map(({ text }) => text);
  assert.deepEqual(texts, ["One", "Alice sat down by the river.", "She was very tired of it.", "Two", "She slept until the evening came.", "She was very tired of it.", "She slept until the evening came."]);
  assert.equal((await openPackage(output)).chapters.length, 2);

  assert.equal((await generate(["--chapters", "1,2"])).code, 0);
  const { starts, asked } = await requests(data);
  assert.equal(asked.length, texts.length);
  // Twice in each run: it is closed after a chapter that fails, and to align the one before.
  assert.equal(starts.length, 4);
});

test("says a very long sentence in pieces that are still one passage", async () => {
  const long = `Alice ${"was beginning to get very tired of it, ".repeat(45)}and slept.`;
  const { data, output, narrator, generate } = await ready({ pages: { "1.xhtml": `<p>${long}</p>` } });
  await narrator(["--choose", "rupert"]);
  const result = await generate(["--chapters", "1"]);
  assert.equal(result.err, "");
  const texts = (await requests(data)).asked.map(({ text }) => text);
  assert.equal(texts.length, 2);
  assert.equal(texts.join(" "), long);
  assert.ok(texts[0]!.length <= 1000 && texts[0]!.endsWith(","));

  const { chapters } = await openPackage(output);
  const [sentence, ...others] = chapters[0]!.blocks.flatMap((block) => block.sentences);
  assert.deepEqual([sentence!.text, others], [long, []]);
  // Between the pieces there are only the 40 ms that are kept at each side.
  const [first, second] = texts.map((text) => 70 * text.length) as [number, number];
  assert.ok(Math.abs(sentence!.endMs - sentence!.startMs - first - second - 160) <= 30);
  // More than the aligner takes at once, which it is given whole all the same.
  assert.ok(sentence!.endMs - sentence!.startMs > 30_000);
  assert.ok(sentence!.words.every(({ startMs }) => startMs !== undefined));

  await generate(["--chapters", "1"]);
  assert.equal((await requests(data)).asked.length, 2);
});

test("cuts a long text without punctuation between words, or anywhere but inside a character", async () => {
  const data = await tempFolder();
  await installVoice(data);
  const model = zonos3(data, {});
  const how = { voice: "Rupert", decoder: "small", seed: 1 } as const;
  try {
    const words = "tired ".repeat(200).trim();
    const letters = `a${"𝒳".repeat(600)}`;
    await model.say(words, how);
    await model.say(letters, how);
    const texts = (await requests(data)).asked.map(({ text }) => text);
    assert.equal(texts.length, 4);
    assert.equal(texts.slice(0, 2).join(" "), words);
    assert.equal(texts.slice(2).join(""), letters);
    assert.ok(texts.every((text) => text.length <= 1000 && !/\p{Cs}/u.test(text)));
  } finally {
    model.close();
  }
});

test("does not keep what the model was cut in the middle of", async () => {
  const { data, narrator, generate } = await ready();
  await narrator(["--choose", "rupert"]);
  const endless = join(layout(data).folder, "endless");
  await writeFile(endless, "0");
  const stopped = await generate(["--chapters", "2"]);
  assert.equal(stopped.code, 1);
  assert.match(stopped.err, /^Chapter 2 failed: The voice model could not say a sentence in 3 tries: it went on until it was cut \(it starts with "Two"\)/);
  await rm(endless);
  assert.equal((await generate(["--chapters", "2"])).code, 0);
  assert.deepEqual((await requests(data)).asked.map(({ text, seed }) => `${seed} ${text}`), ["1 Two", "2 Two", "3 Two", "1 Two", "1 She slept until the evening came."]);
});

test("tries another seed when the voice cannot say a sentence, and counts it as said again", async () => {
  const { data, output, narrator, generate } = await ready();
  await narrator(["--choose", "rupert"]);
  await writeFile(join(layout(data).folder, "endless"), "10 1");
  const result = await generate(["--chapters", "2"]);
  assert.equal(result.err, "");
  assert.match(result.out, /1 of 2 passages was said again \(50%\)\..*\nEvery passage was heard as it is written\.\n/);
  assert.deepEqual((await requests(data)).asked.map(({ text, seed }) => `${seed} ${text}`).slice(0, 2), ["1 Two", "1 She slept until the evening came."]);
  assert.deepEqual((await listened(data)).map(({ text, seed }) => `${seed} ${text}`), ["1 Two", "2 She slept until the evening came."]);
  assert.equal((await openPackage(output)).chapters.length, 1);
});

test("does not try again when the voice stops", async () => {
  const { data, narrator, generate } = await ready();
  await narrator(["--choose", "rupert"]);
  await writeFile(join(layout(data).folder, "crash"), "");
  const result = await generate(["--chapters", "2"]);
  assert.equal(result.code, 1);
  assert.match(result.err, /^Chapter 2 failed: The voice model stopped\./);
  const { starts, asked } = await requests(data);
  assert.deepEqual([starts.length, asked.length], [1, 1]);
});

test("says again in halves what takes longer than its length says, and gives up when that does not help", async () => {
  const data = await tempFolder();
  await installVoice(data);
  const endless = join(layout(data).folder, "endless");
  const model = zonos3(data, {});
  const how = { voice: "Rupert", decoder: "small", seed: 1 } as const;
  try {
    const numbers = Array.from({ length: 180 }, (_, i) => `${1000 + i}`).join(" ");
    await writeFile(endless, "300");
    const samples = await model.say(numbers, how);
    const texts = (await requests(data)).asked.map(({ text }) => text);
    const whole = texts.filter((text) => text.length <= 300);
    assert.equal(whole.join(" "), numbers);
    assert.ok(samples.length < 44_100 * 0.071 * numbers.length);

    await writeFile(endless, "0");
    await assert.rejects(model.say(numbers, how), /it went on until it was cut \(it starts with "1000 1001/);
    assert.ok((await requests(data)).asked.length - texts.length <= 5);
  } finally {
    model.close();
  }
});

test("does not let a book give orders to the voice server", async () => {
  const { data, output, narrator, generate } = await ready({ pages: { "1.xhtml": "<p>Alice\uE003sat \uE000down\uE00A.</p>" } });
  await narrator(["--choose", "rupert"]);
  assert.equal((await generate(["--chapters", "1"])).code, 0);
  assert.deepEqual((await requests(data)).asked.map(({ text }) => text), ["Alice sat  down ."]);
  assert.equal((await openPackage(output)).chapters[0]!.blocks[0]!.sentences[0]!.text, "Alice\uE003sat \uE000down\uE00A.");

  const nothing = await zonos3(data, {}).say("\uE002", { voice: "Rupert", decoder: "small", seed: 1 });
  assert.ok(nothing.length && nothing.every((sample) => sample === 0));
  assert.equal((await requests(data)).starts.length, 1);
});

test("finds out that ffmpeg is missing before starting the voice", async () => {
  const { file, data, narrator } = await ready();
  await narrator(["--choose", "rupert"]);
  const env = { PATH: await tempFolder() };
  for (const args of [["narrator", file], ["generate", file, "--translate-to", "es", "--chapters", "1"]]) {
    const result = await run(args, { data, env });
    assert.equal(result.code, 1);
    assert.equal(result.err, "awen needs ffmpeg to write the audio, and it is not installed.\n");
  }
  assert.deepEqual((await requests(data)).starts, []);
});

test("keeps the chapters that were generated while the samples were made", async () => {
  const { data, narrator } = await ready();
  await narrator(["--choose", "rupert"]);
  const [fingerprint] = await readdir(join(data, "books"));
  const path = join(data, "books", fingerprint!, "narration.json");
  const chapters = [{ start: 0, narrator: "Rupert", decoder: "small" }];
  // Another run saves its chapter while the sample is encoded.
  const tools = await tempFolder();
  await writeFile(join(tools, "narration.json"), JSON.stringify({ ...JSON.parse(await readFile(path, "utf8")), chapters }));
  await writeFile(join(tools, "ffmpeg"), `#!/bin/sh\nPATH='${process.env.PATH}'\ncp '${tools}/narration.json' '${path}'\nexec ffmpeg "$@"\n`, { mode: 0o755 });
  const result = await narrator(["--voices", "imogen"], { keys: [ENTER], env: { PATH: tools } });
  assert.match(result.out, /Imogen is the Narrator/);
  const saved = JSON.parse(await readFile(path, "utf8"));
  assert.deepEqual([saved.narrator, saved.chapters], ["Imogen", chapters]);
});

test("says a sentence again when words are added or missing, keeps the best take and lists what to listen to", async () => {
  const { data, output, narrator, generate } = await ready();
  await narrator(["--choose", "rupert"]);
  await mishear(data, {
    "Alice sat down by the river.": ["Alice sat by the river."],
    "She was very tired of it.": ["She was tired.", "She was very very tired of it.", "She very tired."],
  });
  const result = await generate(["--chapters", "1"]);
  assert.equal(result.err, "");
  assert.deepEqual((await listened(data)).map(({ text, seed }) => `${seed} ${text}`), ["1 One", "1 Alice sat down by the river.", "2 Alice sat down by the river.", "1 She was very tired of it.", "2 She was very tired of it.", "3 She was very tired of it."]);
  assert.match(result.out, /2 of 3 passages were said again \(66\.7%\)\. Listening and saying again took 0:00:0\d\./);
  assert.match(result.out, /Listen to this passage, which was still not heard as written:\n\n {2}Chapter 1 at 0:00:0\d {2}She was very tired of it\.\n {4}"very" added\n$/);
  assert.equal((await openPackage(output)).chapters.length, 1);

  // Nothing is said or heard twice, and the list is the same.
  const again = await generate(["--chapters", "1"]);
  assert.equal((await listened(data)).length, 6);
  assert.equal((await requests(data)).asked.length, 6);
  assert.match(again.out, /2 of 3 passages were said again \(66\.7%\)\.\nListen to this passage/);
});

test("lists where a passage starts rounded down, and not all of a very long one", async () => {
  // The fake voice takes 0.07 seconds a character, so the second sentence starts at 7.51.
  const first = `${"Alice sat down by it, ".repeat(4)}${"a".repeat(13)}.`;
  const long = `She ${"was very tired of the river, ".repeat(20)}and slept.`;
  const { data, narrator, generate } = await ready({ pages: { "1.xhtml": `<p>${first} ${long}</p>` } });
  await narrator(["--choose", "rupert"]);
  await mishear(data, { [long]: Array(3).fill(long.replaceAll("river", "reader")) });
  const { out } = await generate(["--chapters", "1"]);
  const [, time, shown, differences] = /Chapter 1 at (\S+) {2}(.*)\n {4}(.*)\n$/.exec(out)!;
  assert.equal(time, "0:00:07");
  assert.ok(shown!.length <= 201 && shown!.endsWith("…") && long.startsWith(shown!.slice(0, -1)));
  assert.equal(differences, `${Array(8).fill('"river" heard as "reader"').join(", ")}, and 12 more`);
});

test("says once what is only heard spelled another way", async () => {
  const { data, narrator, generate } = await ready();
  await narrator(["--choose", "rupert"]);
  await mishear(data, { "She slept until the evening came.": ["She slept until the eve ning came"] });
  const result = await generate(["--chapters", "2"]);
  assert.match(result.out, /0 of 2 passages were said again \(0%\).*\nEvery passage was heard as it is written\.\n/);
});

test("needs the transcriber before it generates", async () => {
  const { data, narrator, generate } = await ready();
  await narrator(["--choose", "rupert"]);
  await rm(transcriber(data).server);
  assert.match((await generate(["--chapters", "1"])).err, /transcriber.*not set up\. Run: awen setup/);
  assert.equal((await requests(data)).asked.length, 0);
});

test("tells a name that opens a sentence by how the whole book uses it, also in chapters that are not generated", async () => {
  const pages = { "1.xhtml": "<h1>One</h1><p>Oakshott looked up at him.</p>", "2.xhtml": "<h1>Two</h1><p>Then she asked Oakshott about it.</p>" };
  const { data, narrator, generate } = await ready({ ...book, pages });
  await narrator(["--choose", "rupert"]);
  await mishear(data, { "Oakshott looked up at him.": ["Oakshot looked up at him."] });
  assert.match((await generate(["--chapters", "1"])).out, /0 of 2 passages were said again/);
});

/** What a run leaves in the transcriber's folder only while it lasts. */
const ownFiles = async (data: string): Promise<string[]> => (await readdir(transcriber(data).folder)).filter((name) => /^(passage|server)-/.test(name)).sort();

test("fails the chapter when the transcriber crashes or answers something else", async () => {
  const { data, narrator, generate } = await ready();
  await narrator(["--choose", "rupert"]);
  for (const [fault, message, logged = /^/] of [
    ["crash", /The transcriber stopped\. What it said is in .*server\.log/],
    ["error", /^Chapter 1 failed: The transcriber could not hear a sentence: it answered with an error \(it starts with "One"\)\. What it said is in .*server\.log\.\n$/, /^\nIt answered: out of memory\n$/],
    ["nonsense", /^Chapter 1 failed: The transcriber could not hear a sentence: its answer was not understood \(it starts with "One"\)\. What it said is in .*server\.log\.\n$/, /^\nIt answered: \{"words":\[\],"more":"a{1900,2000}\n$/],
  ] as const) {
    await breakTranscriber(data, fault);
    const result = await generate(["--chapters", "1"]);
    assert.equal(result.code, 1);
    assert.match(result.err, message);
    assert.match(await readFile(transcriber(data).serverLog, "utf8"), logged);
    assert.deepEqual(await ownFiles(data), []);
  }
});

test("does not wait forever for a transcriber that never answers", async () => {
  const { data } = await ready();
  await breakTranscriber(data, "silence");
  const hearing = parakeet(data, { PATH: process.env.PATH }, 200);
  await assert.rejects(hearing.transcribe(new Int16Array(100), 44_100), /The transcriber stopped\./);
  hearing.close();
  assert.deepEqual(await ownFiles(data), []);
});

test("leaves nothing of its own beside the transcriber when it is stopped", async () => {
  const { data, file, output, narrator } = await ready();
  await narrator(["--choose", "rupert"]);
  await breakTranscriber(data, "silence");
  const child = spawn(process.execPath, [CLI, "generate", file, "--translate-to", "es", "--output", output, "--chapters", "1"], { env: { PATH: withClaude(), AWEN_DATA_DIR: data } });
  while ((await ownFiles(data)).length < 2) await new Promise((resolve) => setTimeout(resolve, 20));
  // Another run at the same time has its own.
  assert.deepEqual(await ownFiles(data), [`passage-${child.pid}.wav`, `server-${child.pid}.json`]);
  child.kill("SIGINT");
  assert.deepEqual(await once(child, "exit"), [130, null]);
  assert.deepEqual(await ownFiles(data), []);
});

test("warns about chapters that another Narrator read", async () => {
  const { data, narrator, generate } = await ready();
  await narrator(["--choose", "rupert"]);
  assert.doesNotMatch((await generate(["--chapters", "1"])).out, /Warning/);
  await narrator(["--choose", "savannah"]);
  assert.match((await generate(["--chapters", "2"])).out, /Warning: chapter 1 of this book was generated with Rupert, not with Savannah\./);
  // Made again, it has nothing left to warn about.
  const before = (await requests(data)).asked;
  assert.doesNotMatch((await generate(["--chapters", "1-2"])).out, /Warning/);
  const again = (await requests(data)).asked.slice(before.length);
  assert.deepEqual(again.map(({ text }) => text), ["One", "Alice sat down by the river.", "She was very tired of it."]);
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

test("leaves out of the estimate every passage that waits for the model to start", () => {
  let out = "";
  const line = estimator(["a", "b", "c", "d", "e"].map((text) => ({ text })), { isTTY: true, write: (text: string) => (out = text) } as never);
  line.passage({ characters: 1, ms: 600_000 });
  line.passage({ characters: 1, ms: 60_000 });
  line.modelClosed();
  line.passage({ characters: 1, ms: 600_000 });
  line.passage({ characters: 1, ms: 60_000 });
  assert.match(out, /4 of 5 passages, about 1 min left/);
});

test("measures loudness as the standard does", () => {
  // A full-scale sine near 1 kHz is at -3.01 LUFS.
  const sine = Int16Array.from({ length: 48_000 }, (_, i) => Math.round(32767 * Math.sin((2 * Math.PI * 997 * i) / 48_000)));
  assert.ok(Math.abs(loudness(sine, 48_000) + 3.01) < 0.05, `${loudness(sine, 48_000)}`);
  assert.equal(loudness(new Int16Array(48_000), 48_000), -Infinity);
});
