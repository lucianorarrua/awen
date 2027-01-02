import assert from "node:assert/strict";
import { execFile, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { access, copyFile, mkdir, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { writePackage } from "../src/book-package.ts";
import { toBook } from "../src/book.ts";
import { narrateChapter } from "../src/chapter.ts";
import { UnusableImage, type Encode, type Narration } from "../src/ports.ts";
import { listen, openPackage, wordsOf } from "./packages.ts";
import { installVoice } from "./fake-voice.ts";
import { epub, type EpubOptions } from "./make-epub.ts";
import { run, save, tempFolder, withClaude, type Options, type Result } from "./run.ts";

const [SPACE, ENTER, DOWN, ESCAPE] = [" ", "\r", "\x1b[B", "\x1b"];
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const alice: EpubOptions = {
  pages: {
    "1.xhtml": "<p>Copyright</p>",
    "2.xhtml": "<h1>One</h1><p>Alice sat down. She was “very” tired.</p>",
    "3.xhtml": "<h1>Two</h1><p>She slept.</p>",
    "4.xhtml": "<h1>Three</h1><p>She woke up.</p>",
  },
  contents: ["Copyright", "One", "Two", "Three"].map((title, i) => `<li><a href="${i + 1}.xhtml">${title}</a></li>`).join(""),
};

/** Inspects a book, accepts the proposal, and generates with the options given. */
async function generate(book: EpubOptions, args: string[], options: Options = {}): Promise<Result & { path: string }> {
  const file = await save(epub(book));
  const data = await prepared(file);
  const path = join(await tempFolder(), "out.awen");
  return { ...(await run(["generate", file, "--translate-to", "es", "--output", path, ...args], { data, ...options })), path };
}

/** A data folder with the voice set up, the proposal accepted for a book and a Narrator chosen. */
async function prepared(file: string): Promise<string> {
  const { data } = await run(["inspect", file], { keys: [ENTER] });
  await installVoice(data);
  await run(["narrator", file, "--choose", "savannah", "--language", "en"], { data });
  return data;
}

test("packages the chosen chapters with the whole book's contents", async () => {
  const result = await generate(alice, ["--chapters", "1,3"]);
  assert.equal(result.err, "");
  assert.equal(result.code, 0);
  const { index, chapters, files } = await openPackage(result.path);

  assert.equal(index.version, 1);
  assert.equal(index.book.title, "Alice's Adventures in Wonderland");
  assert.deepEqual(index.book.authors, ["Lewis Carroll"]);
  assert.equal(index.book.language, "en");
  assert.equal(index.translationLanguage, "es");
  assert.deepEqual(
    index.contents.map(({ title, start, end, words, narrated, chapter }) => [title, start, end, words, narrated, chapter !== undefined]),
    [["Copyright", 0, 9, 1, false, false], ["One", 9, 43, 8, true, true], ["Two", 43, 55, 3, true, false], ["Three", 55, 70, 4, true, true]],
  );
  assert.deepEqual(chapters[0]!.blocks.map(({ sentences }) => sentences.map(({ at, text }) => [at, text])), [[[9, "One"]], [[12, "Alice sat down."], [25, "She was “very” tired."]]]);
  assert.deepEqual(wordsOf(chapters[0]!.blocks[1]!.sentences[1]!), ["She", "was", "very", "tired"]);

  for (const { chapter } of index.contents) {
    if (!chapter) continue;
    const sound = await listen(files.get(chapter.audio)!);
    assert.deepEqual([sound.codec, sound.channels, sound.container], ["opus", 1, "ogg"]);
    assert.ok(Math.abs(sound.ms - chapter.durationMs) <= 1, `${sound.ms} is ${chapter.durationMs}`);
  }
});

/** The package file of a book, with other metadata and more items. */
const opf = (metadata: string, items = "") =>
  `<package xmlns:opf="http://www.idpf.org/2007/opf"><metadata>${metadata}</metadata><manifest><item id="p" href="1.xhtml"/>${items}</manifest><spine><itemref idref="p"/></spine></package>`;
const withOpf = (metadata: string, items = "", files = {}): EpubOptions => ({ pages: { "1.xhtml": "<p>Alice sat.</p>" }, files: { "OEBPS/book.opf": opf(metadata, items), ...files } });

test("any tool opens a package once renamed", async () => {
  const { path } = await generate(alice, ["--chapters", "1"]);
  const renamed = join(dirname(path), "out.zip");
  await copyFile(path, renamed);
  const { stdout } = await promisify(execFile)("unzip", ["-t", renamed]);
  assert.match(stdout, /No errors detected/);
});

test("words are counted in characters, not in what they take in memory", async () => {
  const { path } = await generate({ pages: { "1.xhtml": "<p>😀 Alice’s 𝒳-ray, 3.5 e\u0301lan.</p>" } }, ["--chapters", "1"]);
  const sentence = (await openPackage(path)).chapters[0]!.blocks[0]!.sentences[0]!;
  assert.deepEqual(wordsOf(sentence), ["Alice’s", "𝒳-ray", "3.5", "e\u0301lan"]);
  assert.equal(sentence.words[0]!.from, 2);
});

test("keeps the silence before the first word, and leaves out the times that are not known", async () => {
  const unread = { footnotes: 0, images: 0, tables: 0, formulas: 0 };
  const book = toBook({ title: "Alice", authors: [], language: "en", sections: [{ title: "One", narrate: true, blocks: [[{ text: "Alice sat down. She slept.", silent: false }]], between: [], unread }], cover: async () => undefined, image: () => Promise.reject(new UnusableImage("none")) });
  // A thousand samples a second, so that samples and milliseconds are the same.
  const passage = { samples: new Int16Array(1000), spoken: { from: 200, to: 900 } };
  const narration: Narration = {
    sampleRate: 1000,
    async *narrate() {
      yield { ...passage, words: [undefined, { from: 400, to: 600 }, undefined] };
      yield { ...passage, words: [undefined, undefined] };
    },
  };
  const encode: Encode = async (samples) => {
    for await (const _ of samples);
    return Buffer.from("sound");
  };
  const path = join(await tempFolder(), "out.awen");
  const details = { language: "en", translationLanguage: "es", cover: undefined, binding: undefined };
  await writePackage(path, { book, allChapters: book.sections, chapters: new Map([[book.sections[0]!, await narrateChapter(book.sections[0]!, narration, encode)]]), details });
  const { index, chapters } = await openPackage(path);
  assert.equal(index.contents[0]!.chapter!.durationMs, 2000);
  assert.deepEqual(chapters[0]!.blocks[0]!.sentences, [
    { at: 0, text: "Alice sat down.", startMs: 200, endMs: 900, words: [{ from: 0, to: 5 }, { from: 6, to: 9, startMs: 400, endMs: 600 }, { from: 10, to: 14 }] },
    { at: 13, text: "She slept.", startMs: 1200, endMs: 1900, words: [{ from: 0, to: 3 }, { from: 4, to: 9 }] },
  ]);
});

test("carries the cover, however the book names it", async () => {
  const image = '<item id="c" href="art/c.png" media-type="image/png"';
  const files = { "OEBPS/art/c.png": PNG };
  for (const book of [withOpf("", `${image} properties="cover-image"/>`, files), withOpf('<meta name="cover" content="c"/>', `${image}/>`, files), withOpf('<meta name="cover" content="art/c.png"/>', `${image}/>`, files)]) {
    const result = await generate(book, ["--chapters", "1", "--language", "en"]);
    const { index, files } = await openPackage(result.path);
    assert.equal(index.book.cover, "cover.png");
    assert.deepEqual(files.get("cover.png"), PNG);
    assert.doesNotMatch(result.out, /no cover/);
  }
});

test("goes on without a cover that is missing or cannot be shown, and says so", async () => {
  const item = '<item id="c" href="c.svg" properties="cover-image"/>';
  for (const book of [alice, withOpf("<language>en</language>", item), withOpf("<language>en</language>", item, { "OEBPS/c.svg": "<svg/>" })]) {
    const result = await generate(book, ["--chapters", "1"]);
    assert.equal((await openPackage(result.path)).index.book.cover, undefined);
    assert.match(result.out, /no cover/);
  }
});

test("names everyone who wrote the book, and nobody who did something else", async () => {
  const authors = async (metadata: string) => (await openPackage((await generate(withOpf(`<language>en</language>${metadata}`), ["--chapters", "1"])).path)).index.book.authors;
  assert.deepEqual(await authors('<creator opf:role="aut">Ann</creator><creator>Bob</creator><creator opf:role="ill">Cy</creator>'), ["Ann", "Bob"]);
  assert.deepEqual(await authors('<creator id="a">Ann</creator><creator id="b">Bob</creator><meta refines="#b" property="role">trl</meta>'), ["Ann"]);
  // Someone can do several things.
  const both = ["ill", "aut"].map((role) => `<meta refines="#a" property="role">${role}</meta>`).join("");
  assert.deepEqual(await authors(`<creator id="a">Ann</creator>${both}<creator opf:role="AUT">Bob</creator><creator opf:role="">Cy</creator>`), ["Ann", "Bob", "Cy"]);
  assert.deepEqual(await authors(""), []);
});

test("suggests a Binding only when asked, whatever its name", async () => {
  const binding = async (...args: string[]) => (await openPackage((await generate(alice, ["--chapters", "1", ...args])).path)).index.book.binding;
  assert.equal(await binding(), undefined);
  assert.equal(await binding("--binding", "woven"), "woven");
  assert.equal(await binding("--binding", "one of tomorrow"), "one of tomorrow");
});

test("states both languages as standard tags", async () => {
  const languages = async (said: string, ...args: string[]) => {
    const { index } = await openPackage((await generate(withOpf(`<language>${said}</language>`), ["--chapters", "1", ...args])).path);
    return [index.book.language, index.translationLanguage];
  };
  assert.deepEqual(await languages("en_us"), ["en-US", "es"]);
  assert.deepEqual(await languages("en", "--translate-to", "pt-br"), ["en", "pt-BR"]);
  assert.deepEqual(await languages("en", "--language", "en-GB"), ["en-GB", "es"]);
  assert.deepEqual(await languages("English", "--language", "en"), ["en", "es"]);
});

test("asks for the language of a book that does not say it", async () => {
  for (const said of ["", "English", "und"]) {
    const result = await generate(withOpf(`<language>${said}</language>`), ["--chapters", "1"]);
    assert.equal(result.code, 1);
    assert.match(result.err, /Say it with --language/);
    assert.deepEqual(await readdir(dirname(result.path)), []);
  }
});

test("without a terminal or numbers, lists the chapters", async () => {
  const result = await generate(alice, []);
  assert.equal(result.code, 0);
  assert.match(result.out, /^ +1 +8 {2}One\n +2 +3 {2}Two\n +3 +4 {2}Three\n\nSay which chapters/m);
  assert.deepEqual(await readdir(dirname(result.path)), []);
});

test("in a terminal, lets the person mark the chapters", async () => {
  const result = await generate(alice, [], { keys: [DOWN, SPACE, ENTER] });
  assert.equal(result.code, 0);
  assert.match(result.out, /Which chapters should be generated\?/);
  assert.deepEqual((await openPackage(result.path)).index.contents.map(({ chapter }) => chapter !== undefined), [false, false, true, false]);

  const none = await generate(alice, [], { keys: [ENTER, ESCAPE] });
  assert.match(none.out, /Choose at least one chapter/);

  const cancelled = await generate(alice, [], { keys: [SPACE, ESCAPE] });
  assert.equal(cancelled.code, 130);
  assert.match(cancelled.out, /Nothing was generated\./);
  assert.deepEqual(await readdir(dirname(cancelled.path)), []);
});

test("needs the person to have chosen what to narrate", async () => {
  const file = await save(epub(alice));
  const result = await run(["generate", file, "--translate-to", "es", "--chapters", "1"]);
  assert.equal(result.code, 1);
  assert.equal(result.err, `Choose what to narrate first, in a terminal, with: awen inspect ${file}\n`);

  // The command can be pasted, whatever the name.
  const odd = join(await tempFolder(), "Alice's $(book) 1.epub");
  await writeFile(odd, epub(alice));
  const { err } = await run(["generate", odd, "--translate-to", "es", "--chapters", "1"]);
  const [, pasted] = /with: awen inspect (.*)\n$/.exec(err)!;
  assert.equal(spawnSync("sh", ["-c", `printf %s ${pasted}`], { encoding: "utf8" }).stdout, odd);

  // One section that covers both a chapter that is narrated and one that is not.
  const { data } = await run(["inspect", file], { keys: [ENTER] });
  const joined = await save(epub({ pages: { "1.xhtml": Object.values(alice.pages).join("") } }));
  const other = await run(["generate", joined, "--translate-to", "es", "--chapters", "1"], { data });
  assert.equal(other.code, 1);
  assert.match(other.err, /^This copy of the book is divided differently/);
});

test("refuses a chapter that the book does not have", async () => {
  const result = await generate(alice, ["--chapters", "2-9"]);
  assert.equal(result.code, 1);
  assert.match(result.err, /There is no chapter 9: the book has 3\./);
});

test("explains how to use it when it is asked wrongly", async () => {
  const wrong: [string[], RegExp][] = [
    [["generate", "a.epub"], /Say the language of the translations/],
    [["generate", "--translate-to", "es"], /Say which book to generate/],
    [["generate", "a.epub", "--translate-to", "spanish"], /"spanish" is not the code of a language/],
    [["generate", "a.epub", "--translate-to", "es", "--output", "a.epub"], /has to end in \.awen/],
    [["generate", "a.epub", "--translate-to", "es", "--binding", ""], /--binding needs a name/],
    ...["", "0", "3-1", "one", "1,,2", "-1"].map((chapters): [string[], RegExp] => [["generate", "a.epub", "--translate-to", "es", `--chapters=${chapters}`], /does not say which chapters/]),
    [["inspect", "a.epub", "--chapters", "1"], /--chapters is only for formulas and generate/],
  ];
  for (const [args, message] of wrong) {
    const result = await run(args);
    assert.equal(result.code, 2, args.join(" "));
    assert.match(result.err, message);
    assert.match(result.err, /Usage:/);
  }
});

/** A folder with an `ffmpeg` that works when it is tried at the start, and then does something else. */
async function laterFfmpeg(then: string): Promise<string> {
  const folder = await tempFolder();
  const tried = join(folder, "tried");
  await writeFile(join(folder, "ffmpeg"), `#!/bin/sh\nif [ ! -e '${tried}' ]; then : > '${tried}'; exec /bin/cat > /dev/null; fi\n${then}\n`, { mode: 0o755 });
  return folder;
}

test("replaces a package only once the new one is complete", async () => {
  const first = await generate(alice, ["--chapters", "1"]);
  const file = await save(epub(alice));
  const again = (env: Record<string, string>) => run(["generate", file, "--translate-to", "es", "--chapters", "2,3", "--output", first.path], { data: first.data, env });
  const before = await readFile(first.path);

  const withOnly = (folder: string) => ({ PATH: withClaude(folder) });
  const failed = await again(withOnly(await tempFolder()));
  assert.equal(failed.code, 1);
  assert.equal(failed.err, "awen needs ffmpeg to write the audio, and it is not installed.\n");
  assert.deepEqual(await readFile(first.path), before);

  // One that cannot write this format is found out before anything is said.
  const broken = await tempFolder();
  const folder = await readdir(join(first.data, "books"));
  const passages = () => readdir(join(first.data, "books", folder[0]!, "passages"));
  const said = await passages();
  await writeFile(join(broken, "ffmpeg"), "#!/bin/sh\necho 'Unknown encoder libopus' >&2\nexit 1\n", { mode: 0o755 });
  assert.equal((await again(withOnly(broken))).err, "ffmpeg could not write the audio: Unknown encoder libopus\n");
  assert.deepEqual(await passages(), said);

  const failsLater = async (then: string) => (await again(withOnly(await laterFfmpeg(then)))).err;
  const both = (reason: string) => [2, 3].map((number) => `Chapter ${number} failed: ${reason}\n`).join("");
  assert.equal(await failsLater("echo 'out of memory' >&2; exit 1"), both("ffmpeg could not write the audio: out of memory"));
  assert.equal(await failsLater("exit 1"), both("ffmpeg stopped before writing all the audio."));
  assert.deepEqual(await readFile(first.path), before);

  assert.equal((await again({})).code, 0);
  assert.equal((await openPackage(first.path)).chapters.length, 2);
  assert.deepEqual(await readdir(dirname(first.path)), [basename(first.path)]);
});

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));

/** Generates without saying where, in a folder of its own, and returns what it leaves there. */
async function generatedIn(file: string, data: string, chapters: string[]): Promise<string[]> {
  const folder = await tempFolder();
  for (const list of chapters) {
    const { status, stderr } = spawnSync(process.execPath, [CLI, "generate", file, "--translate-to", "es", "--chapters", list], { cwd: folder, env: { PATH: withClaude(), AWEN_DATA_DIR: data }, encoding: "utf8" });
    assert.equal(status, 0, stderr);
  }
  return (await readdir(folder)).sort();
}

test("a run of the program that leaves out the fake claude fails, and reaches no real one", async () => {
  const file = await save(epub(alice));
  const { status, stderr } = spawnSync(process.execPath, [CLI, "generate", file, "--translate-to", "es", "--chapters", "1"], {
    cwd: await tempFolder(),
    env: { PATH: process.env.PATH, AWEN_DATA_DIR: await prepared(file) },
    encoding: "utf8",
  });
  assert.equal(status, 1);
  // What `test/no-claude` exits with.
  assert.match(stderr, /exit code 97/);
});

test("names the package after the book and its chapters", async () => {
  const { data } = await generate(alice, []);
  assert.deepEqual(await generatedIn(await save(epub(alice)), data, ["1,3", "2-3", "1-3"]), ["book 1,3.awen", "book 2-3.awen", "book.awen"]);
});

test("a default name is never too long to be written", async () => {
  const pages = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`${i}.xhtml`, `<h1>${i}</h1><p>A.</p>`]));
  const { data } = await generate({ pages }, []);
  const file = join(await tempFolder(), `${"ñ".repeat(120)}.epub`);
  await writeFile(file, epub({ pages }));
  const odd = Array.from({ length: 20 }, (_, i) => i * 2 + 1).join(",");
  const [name, ...others] = await generatedIn(file, data, [odd]);
  assert.match(name!, /^ñ+ 20 chapters\.awen$/);
  assert.deepEqual(others, []);
});

test("says when the output has a name that cannot be written", async () => {
  const result = await generate(alice, ["--chapters", "1", "--output", join(await tempFolder(), `${"a".repeat(250)}.awen`)]);
  assert.equal(result.code, 1);
  assert.match(result.err, /^awen could not finish: ENAMETOOLONG/);
});

test("says at once when the output is a folder", async () => {
  const path = join(await tempFolder(), "folder.awen");
  await mkdir(path);
  const result = await generate(alice, ["--chapters", "1", "--output", path]);
  assert.equal(result.code, 1);
  assert.equal(result.err, `${path} is a folder, so the package cannot be written there.\n`);
  assert.doesNotMatch(result.out, /One/);
  assert.deepEqual(await readdir(dirname(path)), ["folder.awen"]);
});

const FULL_DISK = "/dev/full";
const hasFullDisk = await access(FULL_DISK).then(() => true, () => false);

test("stops at the next chapter when the disk is full, and keeps the package that was there", { skip: !hasFullDisk && `needs ${FULL_DISK}` }, async () => {
  const pages = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`${i}.xhtml`, `<h1>Chapter ${i + 1}</h1><p>Alice sat.</p>`]));
  const first = await generate({ pages }, ["--chapters", "1"]);
  const before = await readFile(first.path);
  // What is written to the draft goes to a device that is always full.
  await symlink(FULL_DISK, `${first.path}.${process.pid}.tmp`);
  const result = await run(["generate", await save(epub({ pages })), "--translate-to", "es", "--chapters", "1-8", "--output", first.path], { data: first.data });
  assert.equal(result.code, 1);
  assert.match(result.err, /^awen could not finish: ENOSPC/);
  assert.doesNotMatch(result.out, /Chapter 8/);
  assert.deepEqual(await readFile(first.path), before);
  assert.deepEqual(await readdir(dirname(first.path)), [basename(first.path)]);
});

test("goes on when nobody reads what it says any more", async () => {
  const { data } = await generate(alice, []);
  const folder = await tempFolder();
  const child = spawn(process.execPath, [CLI, "generate", await save(epub(alice)), "--translate-to", "es", "--chapters", "1-3"], { cwd: folder, env: { PATH: withClaude(), AWEN_DATA_DIR: data } });
  let err = "";
  child.stderr.on("data", (chunk) => (err += chunk));
  child.stdout.destroy();
  assert.deepEqual(await once(child, "close"), [0, null]);
  assert.equal(err, "");
  assert.equal((await openPackage(join(folder, "book.awen"))).chapters.length, 3);
});

test("leaves nothing behind when it is stopped", async () => {
  const { data } = await generate(alice, []);
  const file = await save(epub(alice));
  const folder = await tempFolder();
  // Never ends by itself, so the command is always stopped in the middle.
  const tools = await laterFfmpeg(`: > "$(dirname "$0")/started"\nexec sleep 5`);
  const child = spawn(process.execPath, [CLI, "generate", file, "--translate-to", "es", "--chapters", "1"], { cwd: folder, env: { PATH: `${tools}:${withClaude()}`, AWEN_DATA_DIR: data } });
  while (!(await readdir(tools)).includes("started")) await new Promise((resolve) => setTimeout(resolve, 20));
  child.kill("SIGTERM");
  assert.deepEqual(await once(child, "exit"), [143, null]);
  assert.deepEqual(await readdir(folder), []);
});
