import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { access, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { checkSpace } from "../src/files.ts";
import { layout } from "../src/zonos3/layout.ts";
import { fakeClaude, type Reply } from "./fake-claude.ts";
import { alignments, breakTranscriber, installVoice, listened, mishear, requests, scriptAligner } from "./fake-voice.ts";
import { epub } from "./make-epub.ts";
import { openPackage } from "./packages.ts";
import { run, save, tempFolder, type Options, type Result } from "./run.ts";

const CLI = new URL("../src/cli.ts", import.meta.url).pathname;
const LIMIT: Reply = { result: { is_error: true, api_error_status: 429, result: "You've hit your session limit · resets 3:45pm", modelUsage: {} } };

/** Three chapters. Only the second one has "She", which the fake voice can be told to fail with. */
const three = { One: "Alice sat down.", Two: "She gave it up.", Three: "Alice slept." };

/** A book ready to generate, with a fake Claude Code of its own. */
async function prepared(chapters: Record<string, string> = three) {
  const pages = Object.entries(chapters).map(([title, text], i) => [`${i + 1}.xhtml`, `<h1>${title}</h1><p>${text}</p>`]);
  const contents = Object.keys(chapters).map((title, i) => `<li><a href="${i + 1}.xhtml">${title}</a></li>`).join("");
  const file = await save(epub({ pages: Object.fromEntries(pages), contents }));
  const { data } = await run(["inspect", file], { keys: ["\r"] });
  await installVoice(data);
  await run(["narrator", file, "--choose", "rupert"], { data });
  const claude = await fakeClaude();
  const output = join(await tempFolder(), "out.awen");
  const env = { PATH: `${claude.folder}${delimiter}${process.env.PATH}`, AWEN_DATA_DIR: data };
  const args = (chosen: string) => ["generate", file, "--translate-to", "es", "--chapters", chosen, "--output", output];
  return {
    file,
    data,
    claude,
    output,
    env,
    args,
    generate: (chosen = "all", options: Options = {}): Promise<Result> => run(args(chosen), { data, env, ...options }),
    /** The chapters that the package has, and how many of their sentences are translated. */
    packaged: async () => {
      const { index, chapters } = await openPackage(output);
      const titles = index.contents.filter(({ chapter }) => chapter).map(({ title }) => title);
      return titles.map((title, i) => `${title} ${chapters[i]!.blocks.flatMap(({ sentences }) => sentences).filter(({ translation }) => translation).length}`);
    },
  };
}

/** As when the laptop is shut down: nothing gets to clean up, and the models that it started go too. */
async function cutShort(child: ChildProcess): Promise<void> {
  const ended = once(child, "exit");
  process.kill(-child.pid!, "SIGKILL");
  await ended;
}

const said = async (data: string) => (await requests(data)).asked.map(({ text }) => text);

test("generates the whole book with one command", async () => {
  const { generate, packaged } = await prepared();
  const result = await generate("all");
  assert.deepEqual([result.code, result.err], [0, ""]);
  assert.deepEqual(await packaged(), ["One 2", "Two 2", "Three 2"]);
  assert.match(result.out, /\nMade 3 of 3 chapters: 1-3\.\nSaved /);
  assert.doesNotMatch(result.out, /what is left/);
});

test("a chapter that fails is reported with its reason, and the rest continue", async () => {
  const { data, file, output, generate, packaged } = await prepared();
  const broken = join(layout(data).folder, "broken");
  await writeFile(broken, "");
  const result = await generate();
  assert.equal(result.code, 1);
  assert.match(result.err, /^Chapter 2 failed: The voice model could not say a sentence: too long \(it starts with "She gave it up\."\)\n$/);
  assert.deepEqual(await packaged(), ["One 2", "Three 2"]);
  assert.match(result.out, /\nMade 2 of 3 chapters: 1,3\.\n[^]*These failed:\n\n {2}Chapter 2 {2}Two\n {4}The voice model could not say a sentence: too long/);
  assert.ok(result.out.includes(`To do what is left, run:\n  awen generate ${file} --translate-to es --chapters all --output ${output}\n`));

  await rm(broken);
  const before = await said(data);
  assert.equal((await generate()).code, 0);
  assert.deepEqual((await said(data)).slice(before.length), ["She gave it up."]);
  assert.deepEqual(await packaged(), ["One 2", "Two 2", "Three 2"]);
});

test("a model that stops is started again for the next chapter", async () => {
  for (const spoil of [
    // Each one goes away as soon as it has done its harm.
    async (data: string) => writeFile(join(layout(data).folder, "crash"), "once"),
    async (data: string) => breakTranscriber(data, "crash once"),
    async (data: string) => scriptAligner(data, { fault: "crash", once: true }),
  ]) {
    const { data, generate, packaged } = await prepared();
    await spoil(data);
    const result = await generate();
    assert.equal(result.code, 1);
    assert.match(result.err, /^Chapter 1 failed: The (voice model|transcriber|aligner) stopped\..*\n$/);
    assert.deepEqual(await packaged(), ["Two 2", "Three 2"]);
  }
});

test("each chapter is in the package as soon as it is done, and an older package stays until then", async (t) => {
  const { data, env, args, output, packaged } = await prepared();
  await writeFile(output, "older");
  // The voice waits for ever in the third chapter.
  await writeFile(join(layout(data).folder, "hang"), "Three");
  const child = spawn(process.execPath, [CLI, ...args("all")], { env, detached: true });
  t.after(() => cutShort(child));
  let out = "";
  const contents: string[] = [];
  for await (const chunk of child.stdout) {
    out += chunk;
    if (/Placing/.test(out) && !/ 1 {2}One/.test(out)) contents.push(await readFile(output, "utf8"));
    if (/ 2 {2}Two/.test(out)) break;
  }
  assert.deepEqual(new Set(contents), new Set(["older"]));
  assert.deepEqual(await packaged(), ["One 2", "Two 2"]);
  const narration = JSON.parse(await readFile(join(data, "books", (await readdir(join(data, "books")))[0]!, "narration.json"), "utf8"));
  assert.equal(narration.chapters.length, 2);
});

test("after being cut short, the same command repeats nothing and reports every chapter", async () => {
  const { data, claude, env, args, generate, packaged } = await prepared();
  await mishear(data, { "Alice sat down.": ["Alice sat.", "Alice sat.", "Alice sat."] });
  await writeFile(join(layout(data).folder, "hang"), "Three");
  const child = spawn(process.execPath, [CLI, ...args("all")], { env, detached: true });
  let out = "";
  for await (const chunk of child.stdout) if (/ 2 {2}Two/.test((out += chunk))) break;
  while (!(await said(data)).includes("Three")) await new Promise((resolve) => setTimeout(resolve, 20));
  await cutShort(child);

  await rm(join(layout(data).folder, "hang"));
  const [spoken, heard, placed, asked] = [(await said(data)).length, (await listened(data)).length, (await alignments(data)).length, (await claude.calls()).length];
  const result = await generate();
  assert.equal(result.code, 0, result.err);
  assert.deepEqual((await said(data)).slice(spoken), ["Three", "Alice slept."]);
  assert.deepEqual([(await listened(data)).length - heard, (await alignments(data)).length - placed, (await claude.calls()).length - asked], [2, 1, 0]);
  assert.deepEqual(await packaged(), ["One 2", "Two 2", "Three 2"]);
  assert.match(result.out, /\n2 of them were already narrated\.\n/);
  assert.match(result.out, /Made 3 of 3 chapters: 1-3\./);
  assert.match(result.out, /Listen to this passage, which was still not heard as written:\n\n {2}Chapter 1 at 0:00:0\d {2}Alice sat down\.\n {4}"down" not heard\n$/);
});

test("a finished chapter is packaged again without the passages it was made from", async () => {
  const { data, output, generate, packaged } = await prepared();
  await generate("1");
  const [book] = await readdir(join(data, "books"));
  await rm(join(data, "books", book!, "passages"), { recursive: true });
  await rm(output);
  const count = (await said(data)).length;
  assert.equal((await generate("1")).code, 0);
  assert.equal((await said(data)).length, count);
  assert.deepEqual(await packaged(), ["One 2"]);
});

test("a finished chapter that lost a file is made again", async () => {
  const { data, generate, packaged } = await prepared();
  await generate("1");
  const chapters = join(data, "books", (await readdir(join(data, "books")))[0]!, "chapters");
  for (const name of await readdir(chapters, { recursive: true })) if (name.endsWith(".opus")) await writeFile(join(chapters, name), "");
  assert.equal((await generate("1")).code, 0);
  assert.deepEqual(await packaged(), ["One 2"]);
});

test("at the limit of the language model the narration goes on, and the next run only translates", async () => {
  const { data, claude, generate, packaged } = await prepared();
  await claude.plan({ replies: [{}, LIMIT] });
  const result = await generate();
  assert.equal(result.code, 1);
  assert.equal(result.err.match(/limit of your plan/g)!.length, 1);
  assert.deepEqual(await packaged(), ["One 2", "Two 0", "Three 0"]);
  // Nothing more is asked that night.
  assert.equal((await claude.calls()).length, 2);
  assert.match(result.out, /Made 3 of 3 chapters: 1-3\.\n/);
  assert.match(result.out, /Translating stopped: .*resets 3:45pm.*\nMade without full translation: chapters 2-3\.\nTo do what is left, run:\n {2}awen generate /);
  assert.doesNotMatch(result.out, /not fully translated/);

  const count = (await said(data)).length;
  const again = await generate();
  assert.equal(again.code, 0, again.err);
  assert.equal((await said(data)).length, count);
  assert.deepEqual(await packaged(), ["One 2", "Two 2", "Three 2"]);
});

test("any other failure of the language model only stops the translating too", async () => {
  for (const [result, reason] of [
    [{ is_error: true, result: "Connection error" }, /Connection error/],
    [{ modelUsage: { "another-model": { inputTokens: 1, outputTokens: 1, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 } } }, /another-model answered/],
  ] as const) {
    const { claude, generate, packaged } = await prepared();
    await claude.plan({ replies: [{ result }] });
    const { code, err } = await generate();
    assert.equal(code, 1);
    assert.match(err, reason);
    assert.equal((await claude.calls()).length, 1);
    assert.deepEqual(await packaged(), ["One 0", "Two 0", "Three 0"]);
  }
});

test("a chapter whose only sentence is refused does not stop the translating of the rest", async () => {
  const { claude, generate, packaged } = await prepared({ One: "Alice sat.", Two: "One.", Three: "Alice slept." });
  await claude.plan({ flagged: "^(One|Alice sat\\.)$" });
  const result = await generate("all");
  assert.equal(result.code, 0, result.err);
  assert.deepEqual(await packaged(), ["One 0", "Two 2", "Three 2"]);
});

test("says beforehand about how long it will take, counting only what is left", async () => {
  // A thousand words. The voice stops at once, so that only the estimate is made.
  const long = Array.from({ length: 100 }, (_, i) => `Alice was very tired of it in the year ${i + 1}.`).join(" ");
  const { data, generate } = await prepared({ One: long, Two: "Alice slept." });
  const crash = join(layout(data).folder, "crash");
  await writeFile(crash, "");
  const estimate = async (chosen: string) => /This will take about (\d+) min\./.exec((await generate(chosen)).out)?.[1];
  // 1,001 words, at 0.52 s each to say and check, 0.17 to place and 0.12 to translate.
  assert.equal(await estimate("1"), "14");
  // They are translated by now.
  assert.equal(await estimate("1"), "12");
  await rm(crash);
  await generate("1");
  // Nothing is left.
  assert.equal(await estimate("1"), undefined);
});

test("estimates with how long it took in earlier runs", async () => {
  const text = (name: string) => Array.from({ length: 100 }, (_, i) => `${name} was very tired of it in the year ${i + 1}.`).join(" ");
  const { data, generate } = await prepared({ One: text("Alice"), Two: text("Mabel") });
  const estimate = async () => Number(/This will take about (\d+) min\./.exec((await generate("2")).out)![1]);
  const crash = join(layout(data).folder, "crash");
  await writeFile(crash, "");
  assert.equal(await estimate(), 14);
  await rm(crash);
  // The fakes take a few seconds for what the real models take minutes.
  await generate("1");
  await writeFile(crash, "");
  const now = await estimate();
  assert.ok(now < 7, `${now}`);
});

test("says that there is no room before it starts", async () => {
  const folder = await tempFolder();
  await checkSpace([{ folder, bytes: 1 }]);
  await assert.rejects(checkSpace([{ folder, bytes: 1e18 }]), /This needs about 1,000,000,000\.0 GB on the disk of .*, and only [\d,.]+ GB are free\./);
});

const FULL_DISK = "/dev/full";
const hasFullDisk = await access(FULL_DISK).then(() => true, () => false);

test("a full disk ends the run, and the report says where it stopped", { skip: !hasFullDisk && `needs ${FULL_DISK}` }, async () => {
  const { data, generate } = await prepared();
  // The first thing that is measured goes to a device that is always full.
  await symlink(FULL_DISK, join(data, `speeds.json.${process.pid}.tmp`));
  const result = await generate();
  assert.equal(result.code, 1);
  assert.match(result.err, /^awen could not finish: ENOSPC/);
  assert.match(result.out, /Made 0 of 3 chapters\.\nThe run ended before chapters 1-3\./);
  assert.deepEqual(await said(data), []);
});

test("what earlier runs finished is not reported as missing when the run ends early", { skip: !hasFullDisk && `needs ${FULL_DISK}` }, async () => {
  const { data, output, generate, packaged } = await prepared();
  await generate("1-2");
  await symlink(FULL_DISK, join(data, `speeds.json.${process.pid}.tmp`));
  const result = await generate();
  assert.match(result.err, /^awen could not finish: ENOSPC/);
  assert.match(result.out, /Made 2 of 3 chapters: 1-2\.\nIt ended before it wrote the package with chapters 1-2\. Nothing of them has to be made again\.\nThe run ended before chapter 3\.\nTo do what is left/);
  assert.deepEqual(await packaged(), ["One 2", "Two 2"]);

  // With no package there, they are in one before anything else.
  await rm(output);
  await symlink(FULL_DISK, join(data, `speeds.json.${process.pid}.tmp`));
  const again = await generate();
  assert.match(again.err, /^awen could not finish: ENOSPC/);
  assert.match(again.out, /Made 2 of 3 chapters: 1-2\.\nSaved /);
  assert.deepEqual(await packaged(), ["One 2", "Two 2"]);
});

test("a package that is taken away during the run does not take the report with it", async () => {
  const { data, output, claude, env, generate } = await prepared();
  await writeFile(join(layout(data).folder, "broken"), "");
  // It goes whenever something is asked for, the last time for the second chapter, which then fails.
  const taker = await tempFolder();
  await writeFile(join(taker, "claude"), `#!/bin/sh\nrm -f '${output}'\nexec '${claude.folder}/claude' "$@"\n`, { mode: 0o755 });
  const result = await generate("1-2", { env: { ...env, PATH: `${taker}${delimiter}${env.PATH}` } });
  assert.match(result.err, /^Chapter 2 failed: .*\n$/);
  assert.match(result.out, /Made 1 of 2 chapters: 1\.\nSaved [^]*Chapter 2 {2}Two/);
});

test("a chapter that was made before stays in the package when trying its words again fails", async () => {
  const { data, generate, packaged } = await prepared();
  await scriptAligner(data, { fails: "Alice" });
  assert.equal((await generate("1")).code, 0);
  await scriptAligner(data, { fault: "crash" });
  const result = await generate("1");
  assert.equal(result.code, 1);
  assert.deepEqual(await packaged(), ["One 2"]);
  assert.match(result.out, /It stays as an earlier run made it\./);
});
