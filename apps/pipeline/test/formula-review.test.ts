import assert from "node:assert/strict";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { fakeClaude } from "./fake-claude.ts";
import { installVoice, requests } from "./fake-voice.ts";
import { epub, type EpubOptions } from "./make-epub.ts";
import { BLACK, CLEAR, inked } from "./make-image.ts";
import { openPackage, problems } from "./packages.ts";
import { run, save, tempFolder, withClaude, type Options } from "./run.ts";
import { layout } from "../src/zonos3/layout.ts";

const ink = (width: number) => inked(60, 40, { left: 5, top: 5, width, height: 20 }, BLACK, CLEAR);
const files = { "OEBPS/a.png": ink(10), "OEBPS/b.png": ink(20), "OEBPS/blank.png": inked(60, 40, { left: 0, top: 0, width: 0, height: 0 }, BLACK, CLEAR) };
/** An image and text in one sentence, one between paragraphs, and chapters with one formula and none. */
const PAGES = {
  One: '<p>Let <img src="a.png"/> be x<sup>2</sup>. Then</p><div class="equation"><img src="b.png"/></div><p>She sat.</p>',
  Two: "<p>Here y<sub>1</sub> is small.</p>",
  Three: "<p>She slept.</p>",
};
const bookOf = (pages: Record<string, string>, options: Partial<EpubOptions> = {}) =>
  epub({
    pages: Object.fromEntries(Object.entries(pages).map(([title, body], i) => [`${i + 1}.xhtml`, `<h1>${title}</h1>${body}`])),
    contents: Object.keys(pages).map((title, i) => `<li><a href="${i + 1}.xhtml">${title}</a></li>`).join(""),
    files,
    ...options,
  });

async function prepared(pages: Record<string, string> = PAGES) {
  const file = await save(bookOf(pages));
  const { data } = await run(["inspect", file], { keys: ["\r"] });
  await installVoice(data);
  await run(["narrator", file, "--choose", "savannah", "--language", "en"], { data });
  const claude = await fakeClaude();
  const env = { PATH: `${claude.folder}${delimiter}${process.env.PATH}` };
  const output = join(await tempFolder(), "out.awen");
  const folder = join(data, "books", (await readdir(join(data, "books")))[0]!);
  return {
    file,
    claude,
    data,
    output,
    folder,
    formulas: (chapters = "all", answers?: Options["answers"], more: string[] = []) => run(["formulas", file, "--chapters", chapters, ...more], { data, env, ...(answers && { answers }) }),
    generate: (chapters = "all") => run(["generate", file, "--translate-to", "es", "--chapters", chapters, "--output", output], { data, env }),
    said: async () => (await requests(data)).asked.map(({ text }) => text),
    sentences: async () => (await openPackage(output)).chapters.flatMap(({ blocks }) => blocks.flatMap((block) => block.sentences ?? [])),
    page: () => readFile(join(folder, "formulas.html"), "utf8"),
  };
}
type Typed = NonNullable<Options["answers"]>[number];
const ACCEPT: Typed = [/Enter to accept/, "\r"];
const asked = (text: string): Typed => [/Enter to accept/, `${text}\r`];
const [DOWN, ENTER] = ["\x1b[B", "\r"];

test("formulas are proposed, accepted and then read aloud, while the package keeps what is written", async () => {
  const { claude, formulas, generate, said, sentences, output } = await prepared();
  const review = await formulas("all", [ACCEPT, ACCEPT]);
  assert.deepEqual([review.code, review.err], [0, ""]);
  assert.match(review.out, /sent to Anthropic.*usage credits.*\nAsking how to read 4 formulas, 2 of them as images\./);
  assert.match(review.out, /Made 2 requests, which read 2,200 tokens and wrote 1,000\./);
  assert.match(review.out, /Chapter 1 {2}One\n {3}1 {2}“formula one”\n {3}2 {2}x2: “formula two”\n {3}3 {2}“formula three”/);
  const calls = await claude.calls();
  assert.deepEqual(calls.map(({ input }) => input.chapter), ["One", "Two"]);
  assert.deepEqual(calls[0]!.input.formulas, [
    { n: 1, context: "One Let [formula 1] be x2. Then" },
    { n: 2, context: "One Let be [formula 2]. Then", text: "x<sup>2</sup>" },
    { n: 3, context: "Let be x2. Then [formula 3] She sat." },
  ]);
  assert.equal(calls[0]!.images.length, 4);

  const result = await generate();
  assert.deepEqual([result.code, result.err], [0, ""]);
  assert.deepEqual((await said()).filter((text) => text.includes("formula")), ["Let formula one be formula two.", "Then, formula three.", "Here formula one is small."]);
  assert.deepEqual((await sentences()).map(({ text }) => text), ["One", "Let be x2.", "Then", "She sat.", "Two", "Here y1 is small.", "Three", "She slept."]);
  const { chapters } = await openPackage(output);
  assert.deepEqual(problems("chapter", chapters[0]), []);
  const [, let_] = chapters[0]!.blocks.flatMap((block) => block.sentences ?? []);
  assert.deepEqual(let_!.images!.map(({ formula, description }) => [formula, description]), [[true, "formula one"]]);
  assert.equal(let_!.words.length, 3);
  assert.ok(let_!.words.every(({ startMs }) => startMs !== undefined));

  // Nothing is asked or said again.
  const before = (await said()).length;
  await formulas("all", [ACCEPT, ACCEPT]);
  await generate();
  assert.equal((await said()).length, before);
  assert.equal((await claude.calls()).filter(({ input }) => input.formulas).length, 2);
});

test("what the person changes is what is read, and is remembered", async () => {
  const { formulas, generate, said, output } = await prepared();
  const review = await formulas("1", [
    asked("1"),
    [/formula 1\?/, [DOWN, ENTER]],
    [/Write it in words/, " prime\r"],
    asked("3"),
    [/formula 3\?/, [DOWN, DOWN, ENTER]],
    asked("2"),
    [/formula 2\?/, [DOWN, DOWN, DOWN, ENTER]],
    asked("7"),
    [/There is no formula 7/, "\x7f\r"],
  ]);
  assert.equal(review.code, 0, review.out);
  assert.match(review.out, /1 {2}“formula one prime” \(accepted\)/);
  const first = await generate("1");
  assert.equal(first.code, 0, first.out);
  const expected = ["Let formula one prime be x2.", "Then, see the formula on screen."];
  assert.deepEqual((await said()).filter((text) => /^Let|^Then/.test(text)), expected);
  const { chapters } = await openPackage(output);
  // The reading describes the image in full, whatever is said.
  assert.equal(chapters[0]!.blocks.find(({ type }) => type === "image")!.description, "formula three");

  const again = await formulas("1", [asked("3"), [/formula 3\?/, ENTER], ACCEPT]);
  assert.match(again.out, /1 {2}“formula one prime” \(accepted\)/);
  await generate("1");
  assert.deepEqual((await said()).filter((text) => /^Let|^Then/.test(text)), [...expected, "Then, formula three."]);
});

test("an image that is not a formula is a picture like any other, and a long reading becomes the notice", async () => {
  const { claude, formulas, generate, said, output, page } = await prepared({ One: '<p>Let <img src="a.png"/> be.</p><div class="equation"><img src="b.png"/></div>' });
  const long = Array(26).fill("x").join(" ");
  await claude.plan({ replies: [{ formulas: { 1: { kind: "other", reading: "" }, 2: { reading: `${long}.` } } }] });
  const review = await formulas("1", [ACCEPT]);
  assert.match(review.out, /1 {2}not a formula.*\n {3}2 {2}“see the formula on screen” instead of “x x/);
  assert.match(await page(), /instead of “x x[^]*\(accepted\)/);
  await generate();
  assert.ok((await said()).includes("Let be. see the formula on screen."));
  const { chapters } = await openPackage(output);
  const [sentence] = chapters[0]!.blocks.flatMap((block) => block.sentences ?? []).slice(1);
  assert.deepEqual(sentence!.images!.map(({ formula, description }) => [formula, description]), [[undefined, undefined]]);
  assert.equal(chapters[0]!.blocks.find(({ type }) => type === "image")!.description, long);
});

test("a chapter waits until its formulas are accepted, and the others go on", async () => {
  const { formulas, generate, claude, said, output } = await prepared();
  const first = await generate();
  assert.equal(first.code, 1);
  assert.match(first.out, /Warning: chapters 1-2 have formulas, and are not narrated until you check how they are read, with:\n {2}awen formulas \S+ --chapters 1-2\nGenerating 1 of 3 chapters/);
  assert.match(first.out, /Made 1 of 3 chapters: 3\.[^]*Not narrated until you check how their formulas are read: chapters 1-2\./);
  assert.doesNotMatch(first.out, /ended before/);
  assert.ok((await claude.calls()).every(({ input }) => !input.formulas && input.chapter === "Three"));
  assert.deepEqual((await openPackage(output)).index.contents.map(({ chapter }) => chapter !== undefined), [false, false, true]);

  // Without a terminal, nothing is accepted.
  const listed = await formulas();
  assert.equal(listed.code, 0);
  assert.match(listed.out, /file:\/\/\S+formulas\.html[^]*Nothing was accepted[^]*awen formulas \S+ --chapters 1-2\n/);
  assert.equal((await generate()).code, 1);
  await formulas("2", [ACCEPT]);
  const last = await generate();
  assert.match(last.out, /chapter 1 has formulas, and is not narrated[^]*Made 2 of 3 chapters: 2-3\./);
  assert.ok((await said()).includes("Here formula one is small."));
});

test("a chapter that was made before its formulas were read stays as it was", async () => {
  const pages = { One: "<p>Here y<sub>1</sub> is small.</p>" };
  const { folder, formulas, generate, said, sentences } = await prepared(pages);
  // As earlier versions made it: said as it is written, which is also how it is when its formulas are not ones.
  await formulas("1", [asked("1"), [/formula 1\?/, [DOWN, DOWN, DOWN, ENTER]], ACCEPT]);
  assert.equal((await generate()).code, 0);
  // The reading stays, so that it can be taken back.
  assert.deepEqual(Object.values(JSON.parse(await readFile(join(folder, "formulas.json"), "utf8")).formulas), [{ reading: "formula one", say: "nothing" }]);
  const before = (await said()).length;
  await writeFile(join(folder, "formulas.json"), '{"version":1,"formulas":{}}');
  const result = await generate();
  assert.equal(result.code, 1);
  assert.match(result.out, /Made 1 of 1 chapter: 1\.[^]*chapter 1 stays as it was made before, and its formulas are not read yet\./);
  assert.equal((await said()).length, before);
  assert.deepEqual((await sentences()).map(({ text }) => text), ["One", "Here y1 is small."]);
});

test("a chapter made before stays in the package until it is made again, also once its formulas are accepted", async () => {
  const { data, folder, formulas, generate, sentences, output } = await prepared({ One: "<p>She has y<sub>1</sub> now.</p>", Two: "<p>Here z<sub>1</sub> is small.</p>" });
  const nothing: Typed[] = [asked("1"), [/formula 1\?/, [DOWN, DOWN, DOWN, ENTER]], ACCEPT];
  await formulas("all", [...nothing, ...nothing]);
  assert.equal((await generate()).code, 0);
  const inPackage = async () => (await openPackage(output)).index.contents.map(({ chapter }) => chapter?.durationMs);
  const before = await inPackage();
  const broken = join(layout(data).folder, "broken");

  // As when it was made before awen kept what each chapter was saved as.
  const narration = join(folder, "narration.json");
  const { chapters, ...rest } = JSON.parse(await readFile(narration, "utf8"));
  await writeFile(narration, JSON.stringify({ ...rest, chapters: chapters.map(({ key: _, ...chapter }: { key: string }) => chapter) }));
  await formulas("all", [1, 2].flatMap((): Typed[] => [asked("1"), [/formula 1\?/, ENTER], ACCEPT]));
  await writeFile(broken, "");
  const failed = await generate();
  assert.equal(failed.code, 1);
  assert.match(failed.out, /The formulas of chapters 1-2 are read otherwise now\. They stay as they were until they are made again\./);
  assert.match(failed.out, /Made 1 of 2 chapters: 2\.[^]*Chapter 1 {2}One[^]*It stays as an earlier run made it[^]*The package still has chapter 1 as it was made before, until it is made again\./);
  const after = await inPackage();
  assert.equal(after[0], before[0]);
  assert.notEqual(after[1], before[1]);
  await rm(broken);
  const last = await generate();
  assert.equal(last.code, 0, last.out);
  assert.doesNotMatch(last.out, /made before/);
  assert.notEqual((await inPackage())[0], before[0]);
  assert.equal((await sentences()).length, 4);

  // One that was made with a reading stays too, when the reading changes.
  const made = await inPackage();
  await formulas("1", [asked("1"), [/formula 1\?/, [DOWN, DOWN, ENTER]], ACCEPT]);
  await writeFile(broken, "");
  assert.equal((await generate()).code, 1);
  assert.deepEqual(await inPackage(), made);
});

test("a chapter that waits stays with the voice that read it, when there is another Narrator now", async () => {
  const { file, data, folder, generate, sentences } = await prepared({ One: "<p>Here y<sub>1</sub> is small.</p>", Two: "<p>She slept.</p>" });
  // What is accepted as no formula is said as it was before formulas were read.
  await run(["formulas", file, "--chapters", "1"], { data, env: { PATH: withClaude() }, answers: [asked("1"), [/formula 1\?/, [DOWN, DOWN, DOWN, ENTER]], ACCEPT] });
  assert.equal((await generate()).code, 0);
  await writeFile(join(folder, "formulas.json"), JSON.stringify({ version: 1, formulas: {} }));
  await run(["narrator", file, "--choose", "rupert", "--language", "en"], { data });
  const result = await generate();
  assert.match(result.out, /chapter 1 stays as it was made before/);
  assert.deepEqual((await sentences()).map(({ text }) => text), ["One", "Here y1 is small.", "Two", "She slept."]);
  const { chapters } = JSON.parse(await readFile(join(folder, "narration.json"), "utf8"));
  assert.deepEqual(chapters.map(({ narrator }: { narrator: string }) => narrator).sort(), ["Rupert", "Savannah"]);
});

test("decisions that cannot be read are never replaced", async () => {
  const { folder, formulas, generate, claude } = await prepared();
  await writeFile(join(folder, "formulas.json"), "{ damaged");
  for (const command of [() => formulas("all", [ACCEPT, ACCEPT]), generate]) {
    const { code, err } = await command();
    assert.equal(code, 1);
    assert.match(err, /formulas\.json cannot be read/);
  }
  assert.equal(await readFile(join(folder, "formulas.json"), "utf8"), "{ damaged");
  assert.deepEqual(await claude.calls(), []);
});

test("an answer that is not words is asked for once more, and then left for the person, who sees it first", async () => {
  const { claude, formulas } = await prepared({ One: PAGES.One });
  await claude.plan({ replies: [{ formulas: { 2: { reading: "x^2" }, 3: null } }, { formulas: { 1: { reading: "two to the ⁿ" } } }] });
  const result = await formulas("1", [ACCEPT]);
  assert.deepEqual((await claude.calls()).map(({ input }) => input.formulas.length), [3, 2]);
  assert.match(result.out, /1 formula got no reading that can be used\.[^]*\n {3}2 {2}x2: “see the formula on screen”\n {3}1 {2}“formula one”\n {3}3 {2}“formula two”/);
  await formulas("1", [ACCEPT]);
  assert.equal((await claude.calls()).length, 2);
});

test("one that is refused is found by halves", async () => {
  const { claude, formulas } = await prepared({ One: PAGES.One });
  await claude.plan({ flagged: "be \\[formula" });
  const result = await formulas("1");
  assert.match(result.out, /1 formula got no reading/);
  assert.deepEqual((await claude.calls()).map(({ input }) => input.formulas.length), [3, 2, 1, 1, 1]);
});

/** So many formulas as text, each one different. */
const many = (amount: number, letter: string) => `<p>${Array.from({ length: amount }, (_, i) => `${letter}<sub>${i}</sub>`).join(" and ")}.</p>`;

test("after many requests without a usable answer it stops and says so, and only chapters answered whole can be accepted", async () => {
  const { claude, folder, formulas } = await prepared({ Zero: "<p>Here z<sub>1</sub> is small.</p>", One: many(14, "x"), Two: "<p>Here y<sub>1</sub> is small.</p>" });
  await claude.plan({ flagged: "x[01]\\b" });
  const result = await formulas("all", [ACCEPT]);
  assert.equal(result.code, 1);
  assert.match(result.err, /^12 requests in a row got no answer that can be used, so no more is asked in this run\. Run the same command again/);
  const calls = await claude.calls();
  assert.equal(calls.length, 13);
  const [, without, left] = /\n(\d+) formulas got no reading that can be used\.\n(\d+) formulas are still to be asked for\./.exec(result.out)!;
  // The one of the first chapter is the only one with a reading.
  assert.equal(Number(without) + Number(left), 15);
  assert.ok(Number(left) > 1);
  assert.match(result.out, /Accepted the formulas of chapter 1\./);
  assert.doesNotMatch(result.out, /Chapter [23]/);
  const saved = async () => Object.keys(JSON.parse(await readFile(join(folder, "formulas.json"), "utf8")).formulas).length;
  assert.equal(await saved(), 1);
  assert.match(await readFile(join(folder, "formulas.html"), "utf8"), /Its reading was not asked for yet/);

  // The same command goes on with those that are left, and with no other.
  await claude.plan({});
  const again = await formulas("all", [ACCEPT, ACCEPT, ACCEPT]);
  assert.equal(again.code, 0, again.err);
  const asked = (await claude.calls()).slice(calls.length).flatMap(({ input }) => input.formulas);
  assert.equal(asked.length, Number(left));
  assert.equal(await saved(), 16);
});

test("without a terminal it also fails when it gave up, and does not when nothing was left to ask", async () => {
  const one = await prepared({ One: many(14, "x"), Two: "<p>Here y<sub>1</sub> is small.</p>" });
  await one.claude.plan({ flagged: "x[01]\\b" });
  const stopped = await one.formulas();
  assert.equal(stopped.code, 1);
  assert.match(stopped.out, /Nothing was accepted/);
  // Seven and five requests, and the last one is for the last formula.
  const other = await prepared({ One: many(4, "x"), Two: many(3, "y") });
  await other.claude.plan({ flagged: "[xy]\\d" });
  const whole = await other.formulas();
  assert.deepEqual([whole.code, whole.err, (await other.claude.calls()).length], [0, "", 12]);
  assert.match(whole.out, /7 formulas got no reading/);
});

test("images are prepared only to ask about them, and the page shows the others as they are in the book", async () => {
  const { claude, formulas, page } = await prepared();
  const first = await formulas("all", [ACCEPT, ACCEPT]);
  assert.match(first.out, /0 of 2 images prepared/);
  assert.equal((await page()).match(/<img /g)!.length, 2);
  await writeFile(join(claude.folder, "ffmpeg"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const again = await formulas("all", [ACCEPT, ACCEPT]);
  assert.deepEqual([again.code, again.err], [0, ""]);
  assert.doesNotMatch(again.out, /images prepared/);
  assert.ok((await page()).includes(files["OEBPS/a.png"].toString("base64")));
});

test("at the plan's limit it keeps what came, and the same command goes on", async () => {
  const { claude, formulas } = await prepared();
  const limit = { is_error: true, api_error_status: 429, result: "You've hit your session limit · resets 3:45pm", structured_output: null };
  await claude.plan({ replies: [{}, { result: limit }] });
  const result = await formulas("all", [ACCEPT, ACCEPT]);
  assert.equal(result.code, 1);
  assert.match(result.err, /resets 3:45pm.*Run the same command again/);
  // The chapter that was answered whole can be checked already.
  assert.match(result.out, /Accepted the formulas of chapter 1\./);
  assert.doesNotMatch(result.out, /Chapter 2/);
  const again = await formulas("all", [ACCEPT, ACCEPT]);
  assert.equal(again.code, 0);
  assert.deepEqual((await claude.calls()).map(({ input }) => input.chapter), ["One", "Two", "Two"]);
});

test("everything that can be wrong is said before anything is asked", async () => {
  const { claude, folder, formulas } = await prepared();
  await claude.plan({ auth: { loggedIn: false, authMethod: "none" } });
  assert.match((await formulas()).err, /not logged in/);
  await claude.plan({});
  await mkdir(join(folder, "formulas.html"));
  assert.equal((await formulas()).code, 1);
  assert.deepEqual(await claude.calls(), []);
});

test("leaving keeps what was changed and accepts nothing else", async () => {
  const { formulas, folder } = await prepared();
  const result = await formulas("all", [asked("2"), [/formula 2\?/, [DOWN, DOWN, ENTER]], [/Enter to accept/, ["\x1b"]]]);
  assert.equal(result.code, 130);
  const saved = JSON.parse(await readFile(join(folder, "formulas.json"), "utf8"));
  assert.deepEqual(Object.values(saved.formulas), [{ reading: "formula two", say: "notice" }]);
});

test("the page shows each formula with its reading, and nothing of the book can act in it", async () => {
  const { formulas, page } = await prepared({ "One <b>": "<p>Let &lt;script&gt;alert(1)&lt;/script&gt; x<sup>&lt;i&gt;</sup> be.</p><div class=\"equation\"><img src=\"b.png\"/></div>" });
  await formulas("1");
  const html = await page();
  assert.match(html, /Content-Security-Policy" content="default-src 'none'; img-src data:/);
  assert.match(html, /&lt;script&gt;alert/);
  assert.match(html, /<sup>&lt;i&gt;<\/sup>/);
  assert.match(html, /<img alt="" src="data:image\/png;base64,/);
  assert.doesNotMatch(html, /<script|<a |<i>|https?:/);
});

test("a book without formulas asks nothing, writes nothing and changes nothing", async () => {
  const { claude, formulas, generate, folder } = await prepared({ One: '<p>She <i>sat</i>.<sup>1</sup></p><img src="b.png"/>', Two: '<p>On the 2<sup>nd</sup> day.</p><div class="equation"><img src="blank.png"/></div>' });
  const result = await formulas();
  assert.deepEqual([result.code, result.out], [0, "These chapters have no formulas.\n"]);
  const made = await generate();
  assert.equal(made.code, 0, made.out);
  assert.doesNotMatch(made.out, /awen formulas/);
  assert.ok((await readdir(folder)).every((name) => !/formulas|readings/.test(name)));
  assert.ok((await claude.calls()).every(({ input }) => !input.formulas));
});

test("books in other languages are refused before anything is sent", async () => {
  const { claude, formulas } = await prepared();
  const result = await formulas("all", undefined, ["--language", "es"]);
  assert.equal(result.code, 1);
  assert.match(result.err, /only read the formulas of books in English/);
  assert.deepEqual(await claude.calls(), []);
});
