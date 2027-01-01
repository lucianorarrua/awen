import assert from "node:assert/strict";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { fakeClaude, type Reply } from "./fake-claude.ts";
import { installVoice } from "./fake-voice.ts";
import { epub, type EpubOptions } from "./make-epub.ts";
import { openPackage } from "./packages.ts";
import { run, save, tempFolder, type Options, type Result } from "./run.ts";

/** A book with a chapter for each text, under a title. */
const bookOf = (chapters: Record<string, string>, options: Omit<EpubOptions, "pages"> = {}): Buffer =>
  epub({
    pages: Object.fromEntries(Object.entries(chapters).map(([title, text], i) => [`${i + 1}.xhtml`, `<h1>${title}</h1><p>${text}</p>`])),
    contents: Object.keys(chapters).map((title, i) => `<li><a href="${i + 1}.xhtml">${title}</a></li>`).join(""),
    ...options,
  });
const book = bookOf({ One: "Alice sat down. She gave it up.", Two: "She slept." });
/** Seven sentences and their title: more than the requests of a batch can try one by one. */
const long = (name: string) => Array.from({ length: 7 }, (_, i) => `${name} said ${i + 1} words.`).join(" ");

/** A book ready to generate, with a fake Claude Code of its own. */
async function prepared(content = book, chapters = "1,2") {
  const file = await save(content);
  const { data } = await run(["inspect", file], { keys: ["\r"] });
  await installVoice(data);
  await run(["narrator", file, "--choose", "savannah", "--language", "en"], { data });
  const claude = await fakeClaude();
  const path = join(await tempFolder(), "out.awen");
  const generate = (env: Record<string, string> = {}, { output = path, ...options }: Options & { output?: string } = {}): Promise<Result> =>
    run(["generate", file, "--translate-to", "es", "--chapters", chapters, "--output", output], {
      data,
      env: { PATH: `${claude.folder}${delimiter}${process.env.PATH}`, ...env },
      ...options,
    });
  const sentences = async () => (await openPackage(path)).chapters.flatMap(({ blocks }) => blocks.flatMap((block) => block.sentences));
  return { claude, data, generate, sentences };
}

const asked = (calls: { input: { sentences: { text: string }[] } }[]) => calls.map(({ input }) => input.sentences.map(({ text }) => text));
/** The sentences that have a translation saved. */
const translations = async (data: string): Promise<string[]> => {
  const [book] = await readdir(join(data, "books"));
  const folder = join(data, "books", book!, "translations");
  const files = await readdir(folder).catch(() => []);
  const saved = await Promise.all(files.map(async (file) => JSON.parse(await readFile(join(folder, file), "utf8"))));
  return saved.flatMap(({ translation }) => translation ?? []);
};

test("every sentence and word is translated in its chapter, after saying where the text goes", async () => {
  const { claude, generate, sentences } = await prepared();
  await claude.plan({ replies: [{ sentences: { 3: { words: [["0", "She", "Ella", "ʃi"], ["1 3", "gave up", "se rindió", "/ɡeɪv ʌp/"]] } } }] });
  const result = await generate();
  assert.equal(result.err, "");
  assert.equal(result.code, 0);
  assert.match(result.out, /sent to Anthropic.*usage credits.*\nTranslating 5 sentences\.\n/);
  assert.match(result.out, /Anthropic[^]*\nTranslating[^]*\n +1 {2}One, [^]* sentences translated\n[^]*\n +2 {2}Two, [^]*Translated in/);
  assert.match(result.out, /Translated in 2 requests, which read 2,200 tokens and wrote 1,000\./);
  assert.doesNotMatch(result.out, /not fully translated/);

  const all = await sentences();
  assert.deepEqual(all.map((one) => one.translation), ["«One»", "«Alice sat down.»", "«She gave it up.»", "«Two»", "«She slept.»"]);
  // An expression in two parts has one meaning, and "it" none of its own here.
  assert.deepEqual(all[2]!.wordTranslations, [
    { words: [0], translation: "Ella", pronunciation: "ʃi" },
    { words: [1, 3], translation: "se rindió", pronunciation: "ɡeɪv ʌp" },
  ]);

  // The word "it" may be left out, so it was not asked for again. One request for each chapter.
  const calls = await claude.calls();
  assert.deepEqual(asked(calls), [["One", "Alice sat down.", "She gave it up."], ["Two", "She slept."]]);
  assert.equal(calls[0]!.input.sentences[1]!.words, "0:Alice 1:sat 2:down");

  const again = await generate();
  assert.equal(again.code, 0);
  assert.doesNotMatch(again.out, /Anthropic|Translat/);
  assert.equal((await claude.calls()).length, 2);
  assert.equal((await sentences())[2]!.translation, "«She gave it up.»");
});

test("Claude Code gets no API key, no tools and nothing of a project", async () => {
  const { claude, generate } = await prepared();
  const keys = { ANTHROPIC_API_KEY: "a", ANTHROPIC_AUTH_TOKEN: "b", ANTHROPIC_BASE_URL: "c", OPENAI_API_KEY: "d", CLAUDE_CODE_USE_BEDROCK: "1" };
  assert.equal((await generate({ ...keys, CLAUDE_CONFIG_DIR: "/kept" })).code, 0);
  const [{ args, env }] = (await claude.calls()) as [Awaited<ReturnType<typeof claude.calls>>[number]];
  for (const name of Object.keys(keys)) assert.equal(env[name], undefined, name);
  assert.equal(env.CLAUDE_CONFIG_DIR, "/kept");
  assert.equal(env.ANTHROPIC_CONFIG_DIR, "/dev/null");
  assert.equal(args[args.indexOf("--model") + 1], "claude-sonnet-5-6");
  assert.equal(args[args.indexOf("--tools") + 1], "");
  for (const flag of ["-p", "--restricted", "--strict-mcp-config", "--no-session-persistence"]) assert.ok(args.includes(flag), flag);
});

test("it does not start without a subscription", async () => {
  const { claude, generate } = await prepared();
  for (const [auth, why] of [
    [{ authMethod: "none" }, /not logged in/],
    [{ authMethod: "claude.ai", apiKeySource: "/login managed key" }, /holds an API key/],
    [{ authMethod: "third_party", email: "reader@example.com" }, /signed in with "third_party"/],
    [{}, /no answer that can be read/],
  ] as const) {
    await claude.plan({ auth });
    const result = await generate();
    assert.equal(result.code, 1);
    assert.match(result.err, why);
    assert.doesNotMatch(result.out + result.err, /reader@example|Translating/);
  }
  assert.deepEqual(await claude.calls(), []);
});

test("at the plan's limit it stops translating, says when it renews, and continues from there", async () => {
  const { claude, generate, sentences } = await prepared();
  const limit = "You've hit your session limit · resets 3:45pm";
  await claude.plan({ replies: [{}, { result: { is_error: true, api_error_status: 429, result: limit, modelUsage: {} } }] });
  const stopped = await generate();
  assert.equal(stopped.code, 1);
  assert.match(stopped.err, /limit of your plan: You've hit your session limit · resets 3:45pm\. Run the same command again/);

  assert.equal((await generate()).code, 0);
  assert.deepEqual(asked(await claude.calls()).at(-1), ["Two", "She slept."]);
  assert.equal((await claude.calls()).length, 3);
  assert.equal((await sentences()).filter((one) => one.translation).length, 5);
});

test("an answer from another model stops the translating, and nothing of it is kept", async () => {
  const { claude, data, generate } = await prepared();
  const usage = { inputTokens: 1, outputTokens: 1, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 };
  await claude.plan({ replies: [{ result: { modelUsage: { "claude-opus-5-6": usage } } }] });
  const result = await generate();
  assert.equal(result.code, 1);
  assert.match(result.err, /asked for claude-sonnet-5-6 but claude-opus-5-6 answered/);
  assert.deepEqual(await translations(data), []);
});

test("what does not fit its sentence is asked for again, and what never does is said", async () => {
  const { claude, generate, sentences } = await prepared();
  const wrong: Reply = {
    sentences: {
      // The numbers of other words, a number that is not there, and a word twice.
      1: { words: [["0", "Alice", "Alicia", "ˈælɪs"], ["1", "down", "abajo", "daʊn"], ["7", "sat", "se sentó", "sæt"], ["0", "Alice", "otra", "a"]] },
    },
  };
  // The second chapter: one sentence is right, and the other never gets a meaning.
  await claude.plan({ replies: [{ sentences: { 2: wrong.sentences![1]! } }, wrong, wrong, { sentences: { 2: null } }, { sentences: { 1: null } }, { sentences: { 1: null } }] });
  const result = await generate();
  assert.equal(result.code, 0);
  assert.match(result.out, /These 2 sentences are not fully translated/);
  assert.match(result.out, /Chapter 1 {2}Alice sat down\.\n {4}no meaning for "sat", "down"\n/);
  assert.match(result.out, /Chapter 2 {2}She slept\.\n {4}no translation\n/);
  assert.deepEqual(asked(await claude.calls()).slice(0, 3), [["One", "Alice sat down.", "She gave it up."], ["Alice sat down."], ["Alice sat down."]]);

  const all = await sentences();
  assert.deepEqual(all[1]!.wordTranslations, [{ words: [0], translation: "Alicia", pronunciation: "ˈælɪs" }]);
  assert.equal(all[4]!.translation, undefined);
  assert.equal(all[4]!.wordTranslations, undefined);
});

test("a sentence that no answer fits does not stop this run nor the next one", async () => {
  const { claude, generate, sentences } = await prepared();
  const [no2, no1]: Reply[] = [{ sentences: { 2: null } }, { sentences: { 1: null } }];
  await claude.plan({ replies: [{}, no2!, no1!, no1!, no1!, no1!, no1!] });
  for (const calls of [4, 7]) {
    const result = await generate();
    assert.equal(result.code, 0, result.err);
    assert.match(result.out, /This sentence is not fully translated:\n\n {2}Chapter 2 {2}She slept\.\n {4}no translation\n/);
    assert.equal((await claude.calls()).length, calls);
    assert.equal((await sentences()).filter((one) => one.translation).length, 4);
  }
});

test("a sentence that is refused is found by halves, and does not take the others with it", async () => {
  const { claude, generate, sentences } = await prepared(bookOf({ One: "Alice sat. Alice ran. Something forbidden. Alice hid. Alice slept." }), "1");
  await claude.plan({ flagged: "forbidden" });
  const result = await generate();
  assert.equal(result.code, 0, result.err);
  assert.match(result.out, /This sentence is not fully translated:\n\n {2}Chapter 1 {2}Something forbidden\.\n {4}no translation\n/);
  assert.equal((await sentences()).filter((one) => one.translation).length, 5);
  const texts = asked(await claude.calls());
  assert.deepEqual(texts.slice(1), [
    ["One", "Alice sat.", "Alice ran."],
    ["Something forbidden.", "Alice hid.", "Alice slept."],
    ["Something forbidden.", "Alice hid."],
    ["Something forbidden."],
    ["Alice hid."],
    ["Alice slept."],
  ]);
  // Nor is it given as context, which would refuse those that follow it.
  assert.deepEqual((await claude.calls())[5]!.input.sentences[0]!.before, ["Alice sat.", "Alice ran."]);

  // It is the only one asked for in the next run, which goes on without it.
  const again = await generate();
  assert.equal(again.code, 0, again.err);
  assert.deepEqual(asked(await claude.calls()).slice(7), [["Something forbidden."]]);
});

test("a batch takes ten requests at most, and the run goes on without what is left", async () => {
  const { claude, generate, sentences } = await prepared(bookOf({ One: long("Alice"), Two: "She slept." }));
  await claude.plan({ flagged: "Alice|One" });
  const result = await generate();
  // Some of them were never asked for one by one, so there is something left to do.
  assert.equal(result.code, 1);
  assert.match(result.out, /Made without full translation: chapter 1\./);
  const calls = asked(await claude.calls());
  assert.equal(calls.length, 11);
  assert.deepEqual(calls[10], ["Two", "She slept."]);
  assert.match(result.out, /These 8 sentences are not fully translated/);
  assert.equal((await sentences()).filter((one) => one.translation).length, 2);
});

test("asking again for words counts among the ten requests of a batch, and keeps what there was", async () => {
  const { claude, generate, sentences } = await prepared(bookOf({ One: long("Alice") }), "1");
  // Every sentence comes without words. The first half of the batch is refused down to its sentences.
  const bare: Reply = { sentences: Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i + 1, { words: [] }])) };
  await claude.plan({ flagged: "One|said [123] ", replies: Array(20).fill(bare) });
  const result = await generate();
  assert.equal(result.code, 0, result.err);
  // 1 of all, 7 down to the first four, 1 of the other four, and 1 more of those.
  assert.equal((await claude.calls()).length, 10);
  assert.match(result.out, /These 8 sentences are not fully translated/);
  const all = await sentences();
  assert.deepEqual(all.map((one) => one.translation !== undefined), [false, false, false, false, true, true, true, true]);
  // An empty list would say that no word has a meaning.
  assert.ok(all.every((one) => one.wordTranslations === undefined));
});

test("refused sentences do not keep those that follow them from their turn in the next runs", async () => {
  const refused = Array.from({ length: 5 }, (_, i) => `Something forbidden ${i + 1}.`);
  const good = Array.from({ length: 14 }, (_, i) => `Alice said ${i + 1} words.`);
  const { claude, generate, sentences } = await prepared(bookOf({ One: [...refused, ...good].join(" ") }), "1");
  await claude.plan({ flagged: "forbidden|One" });
  const first = await generate();
  assert.equal(first.code, 1);
  assert.match(first.out, /Made without full translation: chapter 1\./);
  const before = (await claude.calls()).length;
  assert.equal(before, 10);

  let runs = 1;
  while ((await generate()).code && runs < 4) runs++;
  assert.ok(runs < 4, "it never ends");
  const all = await sentences();
  assert.deepEqual(all.filter(({ translation }) => translation).map(({ text }) => text), good);
  // What was refused by itself waits until the rest had its turn.
  assert.ok(!asked(await claude.calls())[before]!.includes("One"));

  // By now everything had its turn. What was refused is still tried, without asking for the same again and again.
  const count = (await claude.calls()).length;
  assert.equal((await generate()).code, 0);
  const last = asked(await claude.calls()).slice(count);
  assert.deepEqual(last[0], ["One", ...refused]);
  assert.ok(last.length <= 10);
});

/** Chapters of a title and a sentence, so that each one is a small batch. */
const many = (count: number) => bookOf(Object.fromEntries(Array.from({ length: count }, (_, i) => [`Part ${i + 1}`, `Alice said ${i + 1} words.`])));
/** An answer without any of the sentences. */
const nothing: Reply = { sentences: { 1: null, 2: null } };

test("answers that never fit stop the translating after twenty requests, and what came before is kept", async () => {
  const { claude, data, generate } = await prepared(many(9), "1-9");
  await claude.plan({ replies: [{}, ...Array(40).fill(nothing)] });
  const result = await generate();
  assert.equal(result.code, 1);
  assert.match(result.err, /gave no translation that could be used\.\n$/);
  assert.equal((await claude.calls()).length, 21);
  assert.equal((await translations(data)).length, 2);
});

test("small batches that are refused stop the translating after twenty requests", async () => {
  const { claude, generate } = await prepared(many(9), "1-9");
  // All but the first chapter. Each takes three requests: both sentences, and then one by one.
  await claude.plan({ flagged: "Part [2-9]|said [2-9] " });
  const result = await generate();
  assert.equal(result.code, 1);
  assert.match(result.err, /gave no translation that could be used: API Error: the safeguards flagged this message/);
  assert.equal((await claude.calls()).length, 21);
});

test("what is refused in many chapters does not keep the rest of the book from its turn", async () => {
  const { claude, data, generate } = await prepared(many(12), "1-12");
  await claude.plan({ flagged: "Part ([1-9]|10)$|said ([1-9]|10) " });
  // Each run asks for some more, until the two chapters that are fine had their turn.
  const codes: number[] = [];
  while (codes.at(-1) !== 0 && codes.length < 5) codes.push((await generate()).code);
  assert.deepEqual(codes, [1, 0]);
  assert.deepEqual((await translations(data)).sort(), ["«Alice said 11 words.»", "«Alice said 12 words.»", "«Part 11»", "«Part 12»"]);

  // Trying again what was refused ends by itself too, and that is not a failure.
  const count = (await claude.calls()).length;
  const again = await generate();
  assert.equal(again.code, 0, again.err);
  assert.equal((await claude.calls()).length - count, 20);
});

test("an answer that can be used, even with words missing, starts the count of twenty again", async () => {
  const { claude, generate } = await prepared(many(13), "1-13");
  // Six chapters get nothing in 18 requests. The seventh gets half a sentence at its second try, and nothing more.
  const half: Reply = { sentences: { 1: null, 2: { words: [] } } };
  await claude.plan({ replies: [...Array(19).fill(nothing), half, ...Array(19).fill(nothing)] });
  const result = await generate();
  assert.equal(result.code, 0, result.err);
  assert.equal((await claude.calls()).length, 39);
});

test("refused sentences of several chapters, all that is left, do not stop the next run", async () => {
  const { claude, generate } = await prepared(bookOf({ One: "She slept. Something forbidden.", Two: "Another forbidden thing. She woke." }));
  await claude.plan({ flagged: "forbidden" });
  assert.equal((await generate()).code, 0);
  const before = (await claude.calls()).length;
  const again = await generate();
  assert.equal(again.code, 0, again.err);
  assert.deepEqual(asked(await claude.calls()).slice(before), [["Something forbidden."], ["Another forbidden thing."]]);
});

test("a run that gets nothing it can use says so, without asking for the same again", async () => {
  const { claude, generate } = await prepared();
  const none: Reply = { result: { subtype: "error_max_structured_output_retries", is_error: true, structured_output: null } };
  await claude.plan({ replies: Array(20).fill(none) });
  const result = await generate();
  assert.equal(result.code, 1);
  assert.match(result.err, /gave no translation that could be used: error_max_structured_output_retries/);
  const calls = asked(await claude.calls()).map((texts) => texts.join(" "));
  // Three sentences and two, down to each one.
  assert.equal(calls.length, 8);
  assert.equal(new Set(calls).size, 8);
});

test("what was half done when the limit came goes on with the tries it had left", async () => {
  const { claude, data, generate, sentences } = await prepared();
  const half: Reply = { sentences: { 1: { words: [["0", "Alice", "Alicia", "ˈælɪs"]] } } };
  const limit: Reply = { result: { is_error: true, api_error_status: 429, result: "You've hit your session limit", modelUsage: {} } };
  await claude.plan({ replies: [{ sentences: { 2: half.sentences![1]! } }, limit, half, half] });
  assert.equal((await generate()).code, 1);
  assert.equal((await translations(data)).length, 3);

  const result = await generate();
  assert.equal(result.code, 0, result.err);
  assert.match(result.out, /Translating 3 sentences\./);
  assert.deepEqual(asked(await claude.calls()).slice(1), [["Alice sat down."], ["Alice sat down."], ["Alice sat down."], ["Two", "She slept."]]);
  const kept = (await sentences())[1]!;
  assert.deepEqual(kept.wordTranslations, [{ words: [0], translation: "Alicia", pronunciation: "ˈælɪs" }]);
  assert.ok(!("tries" in kept));

  assert.equal((await generate()).code, 0);
  assert.equal((await claude.calls()).length, 5);
});

test("each sentence comes with those before it, unless they are in the request", async () => {
  const { claude, generate } = await prepared(bookOf({ One: "Alice sat. Alice ran. Alice hid. Alice slept." }), "1");
  await claude.plan({ replies: [{ sentences: { 2: null, 4: null, 5: null } }] });
  assert.equal((await generate()).code, 0);
  const given = (await claude.calls()).map(({ input }) => input.sentences.map(({ text, before }) => [text, before]));
  assert.deepEqual(given, [
    [["One", undefined], ["Alice sat.", undefined], ["Alice ran.", undefined], ["Alice hid.", undefined], ["Alice slept.", undefined]],
    [["Alice sat.", ["One"]], ["Alice hid.", ["One", "Alice sat.", "Alice ran."]], ["Alice slept.", undefined]],
  ]);
});

test("the book is named with its authors only when it has some", async () => {
  for (const [creator, named] of [["<creator>Ann</creator><creator>Bob</creator>", "Tales, by Ann, Bob"], ["", "Tales"]] as const) {
    const opf = `<package><metadata><title>Tales</title><language>en</language>${creator}</metadata><manifest><item id="p" href="1.xhtml"/></manifest><spine><itemref idref="p"/></spine></package>`;
    const { claude, generate } = await prepared(bookOf({ One: "She slept." }, { files: { "OEBPS/book.opf": opf } }), "1");
    assert.equal((await generate()).code, 0);
    assert.equal((await claude.calls())[0]!.input.book, named);
  }
});

test("a word is the same however its letters are encoded", async () => {
  const { claude, generate, sentences } = await prepared(bookOf({ One: "The caf\u00e9 \ufb01lled." }), "1");
  await claude.plan({ replies: [{ sentences: { 2: { words: [["1", "cafe\u0301", "café", "kæˈfeɪ"], ["2", "filled", "se llenó", "fɪld"]] } } }] });
  assert.equal((await generate()).code, 0);
  assert.equal((await claude.calls()).length, 1);
  assert.deepEqual((await sentences())[1]!.wordTranslations!.map(({ words }) => words), [[1], [2]]);
});

test("an answer that went well is not taken for a refusal by what it says", async () => {
  const { claude, generate } = await prepared();
  await claude.plan({ replies: [{ result: { result: "The chapter mentions a Usage Policy and content filtering." } }] });
  assert.equal((await generate()).code, 0);
  assert.equal((await claude.calls()).length, 2);
});

test("asks nothing when the package could not be written afterwards", async () => {
  const { claude, generate } = await prepared();
  const missing = await generate({}, { output: join(await tempFolder(), "missing", "out.awen") });
  assert.equal(missing.code, 1);
  assert.match(missing.err, /^awen could not finish: ENOENT/);

  const noEncoder = await generate({ PATH: claude.folder });
  assert.equal(noEncoder.code, 1);
  assert.equal(noEncoder.err, "awen needs ffmpeg to write the audio, and it is not installed.\n");
  assert.deepEqual(await claude.calls(), []);
});

test("says how to sign in when Claude Code is not installed", async () => {
  const { generate } = await prepared();
  const tools = await tempFolder();
  await writeFile(join(tools, "ffmpeg"), "#!/bin/sh\n/bin/cat > /dev/null\n", { mode: 0o755 });
  const result = await generate({ PATH: tools });
  assert.equal(result.code, 1);
  assert.match(result.err, /Claude Code is not installed.*\/login with the account of your subscription/);
});

test("in a terminal, an error does not follow the progress on its line", async () => {
  const { claude, generate } = await prepared();
  await claude.plan({ replies: [{}, { result: { is_error: true, api_error_status: 429, result: "You've hit your limit", modelUsage: {} } }] });
  const result = await generate({}, { keys: [] });
  assert.equal(result.code, 1);
  assert.match(result.out, /3 of 5 sentences translated\r\x1b\[K/);
});

test("of a very long sentence without a full translation it shows the start", async () => {
  const { claude, generate } = await prepared(bookOf({ One: `Alice saw ${"another cat and ".repeat(40)}slept.` }), "1");
  await claude.plan({ replies: Array(3).fill({ sentences: { 1: { words: [] }, 2: { words: [] } } }) });
  const { code, out } = await generate();
  assert.equal(code, 0);
  assert.match(out, /Chapter 1 {2}Alice saw another.{150,190}…\n {4}no meaning for "Alice", "saw", .{150,190}…\n/);
});

test("a translation is asked for exactly as before formulas were read", async () => {
  const { claude, generate } = await prepared();
  await generate();
  const [{ args, images }] = (await claude.calls()) as [Awaited<ReturnType<typeof claude.calls>>[number]];
  const hidden = args.map((arg, i) => (["--system-prompt", "--json-schema"].includes(args[i - 1]!) ? "…" : arg));
  assert.deepEqual(hidden, [
    ...["-p", "--model", "claude-sonnet-5-6", "--effort", "low", "--tools", "", "--restricted", "--strict-mcp-config", "--no-session-persistence"],
    ...["--settings", '{"switchModelsOnFlag":false}', "--system-prompt", "…", "--json-schema", "…", "--output-format", "json"],
  ]);
  assert.deepEqual(images, []);
});
