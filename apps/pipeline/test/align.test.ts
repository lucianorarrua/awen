import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { layout } from "../src/fusealign/layout.ts";
import { fusealign } from "../src/fusealign/model.ts";
import { isRunning } from "../src/server.ts";
import { alignments, installVoice, requests, scriptAligner } from "./fake-voice.ts";
import { epub } from "./make-epub.ts";
import { openPackage, wordsOf, type SentenceInFile } from "./packages.ts";
import { run, save, tempFolder, withClaude, type Result } from "./run.ts";

const CLI = new URL("../src/cli.ts", import.meta.url).pathname;
const book = {
  pages: {
    "1.xhtml": "<h1>One</h1><p>Alice sat down by the river. She was very tired of it.</p>",
    "2.xhtml": "<h1>Two</h1><p>“Oh dear!” said she.</p>",
  },
  contents: ["One", "Two"].map((title, i) => `<li><a href="${i + 1}.xhtml">${title}</a></li>`).join(""),
};

/** A book with its Narrator chosen and everything set up. */
async function ready(): Promise<{ data: string; args: string[]; generate(): Promise<Result>; sentences(): Promise<SentenceInFile[]> }> {
  const file = await save(epub(book));
  const { data } = await run(["inspect", file], { keys: ["\r"] });
  await installVoice(data);
  await run(["narrator", file, "--choose", "rupert"], { data });
  const output = join(await tempFolder(), "out.awen");
  const args = ["generate", file, "--translate-to", "es", "--output", output, "--chapters", "1,2"];
  return {
    data,
    args,
    generate: () => run(args, { data }),
    sentences: async () => (await openPackage(output)).chapters.flatMap(({ blocks }) => blocks.flatMap(({ sentences }) => sentences)),
  };
}

/** What a run leaves in the aligner's folder only while it lasts. */
const ownFiles = async (data: string): Promise<string[]> => (await readdir(layout(data).folder)).filter((name) => name.startsWith("run-"));

test("places every word of a chapter inside its sentence", async () => {
  const { data, generate, sentences } = await ready();
  const result = await generate();
  assert.equal(result.err, "");
  for (const { startMs, endMs, words } of await sentences()) {
    // The fake gives every word the same time.
    const each = (endMs - startMs) / words.length;
    words.forEach((word, i) => assert.ok(Math.abs(word.startMs! - startMs - i * each) <= 1 && Math.abs(word.endMs! - startMs - (i + 1) * each) <= 1));
  }
  const runs = await alignments(data);
  assert.deepEqual(runs.map(({ tokens }) => tokens), [
    [["One"], ["Alice", "sat", "down", "by", "the", "river."], ["She", "was", "very", "tired", "of", "it."]],
    [["Two"], ["“Oh", "dear!”", "said", "she."]],
  ]);
  assert.ok(runs.every(({ args }) => args.join(" ").includes("-d cpu")));
  assert.match(result.out, /Every word was placed in the audio\. Aligning took 0:00:\d\d\./);
  assert.deepEqual(await ownFiles(data), []);

  assert.equal((await generate()).code, 0);
  assert.equal((await alignments(data)).length, 2);
});

test("says which words have no place, and goes on when a sentence cannot be aligned", async () => {
  const { data, generate, sentences } = await ready();
  await scriptAligner(data, { fails: "She", unplaced: "dear!”" });
  const result = await generate();
  assert.equal(result.code, 0);
  const placed = (await sentences()).map((sentence) => wordsOf(sentence).filter((_, i) => sentence.words[i]!.startMs !== undefined).join(" "));
  assert.deepEqual(placed, ["One", "Alice sat down by the river", "", "Two", "Oh said she"]);
  assert.match(result.out, /7 of 18 words have no place in the audio\. Aligning took 0:00:\d\d\./);
  assert.match(result.out, /The aligner could not work with this sentence:\n\n {2}Chapter 1 {2}She was very tired of it\.\n/);
  // Tried again, since what failed may not fail twice.
  await scriptAligner(data, {});
  assert.match((await generate()).out, /1 of 18 words has no place in the audio\./);
  assert.deepEqual((await alignments(data)).at(-1)!.tokens, [["She", "was", "very", "tired", "of", "it."]]);
});

test("needs the aligner before it generates", async () => {
  const { data, generate } = await ready();
  await rm(layout(data).program);
  assert.match((await generate()).err, /The aligner.*is not set up\. Run: awen setup/);
  assert.equal((await requests(data)).asked.length, 0);
});

test("stops when the aligner does, and keeps what was said", async () => {
  const { data, generate } = await ready();
  for (const fault of ["crash", "nonsense", "short"] as const) {
    await scriptAligner(data, { fault });
    const result = await generate();
    assert.equal(result.code, 1);
    assert.match(result.err, /^The aligner .*What it said is in .*aligner\.log\. Run the same command again to continue\.\n$/);
    assert.match(await readFile(layout(data).log, "utf8"), /on CPU/);
    assert.deepEqual(await ownFiles(data), []);
  }
  await scriptAligner(data, {});
  const said = (await requests(data)).asked.length;
  assert.equal((await generate()).code, 0);
  // Only the second chapter, which was never reached.
  assert.equal((await requests(data)).asked.length, said + 2);
});

test("does not wait forever for an aligner that never ends", async () => {
  const { data } = await ready();
  await scriptAligner(data, { fault: "silence" });
  const aligner = fusealign(data, { PATH: process.env.PATH }, () => 200);
  await assert.rejects(aligner.align([{ samples: new Int16Array(100), sampleRate: 44_100, tokens: ["Alice"] }]), /The aligner stopped\./);
  assert.deepEqual(await ownFiles(data), []);
});

test("leaves nothing of the aligner behind when it is stopped", async () => {
  const { data, args } = await ready();
  await scriptAligner(data, { fault: "silence" });
  const child = spawn(process.execPath, [CLI, ...args], { env: { PATH: withClaude(), AWEN_DATA_DIR: data } });
  let said = "";
  child.stderr.on("data", (chunk) => (said += chunk));
  let aligner = 0;
  while (!aligner) {
    assert.deepEqual([child.exitCode, child.signalCode], [null, null], `it ended before it was stopped: ${said}`);
    await sleep(20);
    aligner = Number(/as process (\d+)\n/.exec(await readFile(layout(data).log, "utf8").catch(() => ""))?.[1] ?? 0);
  }
  assert.deepEqual(await ownFiles(data), [`run-${child.pid}`]);
  child.kill("SIGTERM");
  assert.deepEqual(await once(child, "exit"), [143, null]);
  assert.deepEqual(await ownFiles(data), []);
  // A process that was just killed takes a moment to be gone.
  for (let tries = 0; isRunning(aligner) && tries < 100; tries++) await sleep(20);
  const survived = isRunning(aligner);
  if (survived) process.kill(aligner, "SIGKILL");
  assert.ok(!survived, "the aligner is still running");
});

const clip = (...tokens: string[]) => ({ samples: new Int16Array(100), sampleRate: 44_100, tokens });

test("removes what a run that was killed left, and nothing of one that is still going", async () => {
  const { data } = await ready();
  const dead = spawn(process.execPath, ["--version"]);
  await once(dead, "exit");
  // This one belongs to somebody else, so it cannot even be asked.
  const going = [1, process.ppid].map((pid) => `run-${pid}`);
  for (const name of [`run-${dead.pid}`, ...going]) {
    await mkdir(join(layout(data).folder, name));
    await writeFile(join(layout(data).folder, name, "0.wav"), "");
  }
  await fusealign(data, { PATH: process.env.PATH }).align([clip("Alice")]);
  assert.deepEqual((await ownFiles(data)).sort(), going.sort());
});

test("keeps why a sentence could not be aligned for the whole run", async () => {
  const { data } = await ready();
  await scriptAligner(data, { fails: "She" });
  const aligner = fusealign(data, { PATH: process.env.PATH });
  const log = () => readFile(layout(data).log, "utf8");
  assert.deepEqual((await aligner.align([clip("Alice"), clip("She", "slept.")])).map(Boolean), [true, false]);
  await aligner.align([clip("Alice")]);
  assert.match(await log(), /^Could not align a sentence \(it starts with "She slept\."\): out of memory$/m);
  // Another run tries it again, so it starts its own.
  await fusealign(data, { PATH: process.env.PATH }).align([clip("Alice")]);
  assert.doesNotMatch(await log(), /out of memory/);
});
