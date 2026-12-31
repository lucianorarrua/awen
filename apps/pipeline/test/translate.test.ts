import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { fakeClaude, type Reply } from "./fake-claude.ts";
import { installVoice } from "./fake-voice.ts";
import { epub } from "./make-epub.ts";
import { openPackage } from "./packages.ts";
import { run, save, tempFolder, type Result } from "./run.ts";

const book = epub({
  pages: {
    "1.xhtml": "<h1>One</h1><p>Alice sat down. She gave it up.</p>",
    "2.xhtml": "<h1>Two</h1><p>She slept.</p>",
  },
  contents: ["One", "Two"].map((title, i) => `<li><a href="${i + 1}.xhtml">${title}</a></li>`).join(""),
});

/** A book ready to generate, with a fake Claude Code of its own. */
async function prepared() {
  const file = await save(book);
  const { data } = await run(["inspect", file], { keys: ["\r"] });
  await installVoice(data);
  await run(["narrator", file, "--choose", "savannah", "--language", "en"], { data });
  const claude = await fakeClaude();
  const path = join(await tempFolder(), "out.awen");
  const generate = (env: Record<string, string> = {}, chapters = "1,2"): Promise<Result> =>
    run(["generate", file, "--translate-to", "es", "--chapters", chapters, "--output", path], {
      data,
      env: { PATH: `${claude.folder}${delimiter}${process.env.PATH}`, ...env },
    });
  const sentences = async () => (await openPackage(path)).chapters.flatMap(({ blocks }) => blocks.flatMap((block) => block.sentences));
  return { claude, data, generate, sentences };
}

const asked = (calls: { input: { sentences: { text: string }[] } }[]) => calls.map(({ input }) => input.sentences.map(({ text }) => text));
const translations = async (data: string) => {
  const [book] = await readdir(join(data, "books"));
  return readdir(join(data, "books", book!, "translations")).catch(() => []);
};

test("every sentence and word is translated in its chapter, after saying where the text goes", async () => {
  const { claude, generate, sentences } = await prepared();
  await claude.plan({ replies: [{ sentences: { 3: { words: [["0", "She", "Ella", "ʃi"], ["1 3", "gave up", "se rindió", "/ɡeɪv ʌp/"]] } } }] });
  const result = await generate();
  assert.equal(result.err, "");
  assert.equal(result.code, 0);
  assert.match(result.out, /sent to Anthropic.*usage credits.*\nTranslating 5 sentences\.\n/);
  assert.ok(result.out.indexOf("Anthropic") < result.out.indexOf("Chapter") || !result.out.includes("Chapter"));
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

test("at the plan's limit it stops, says when it renews, and continues from there", async () => {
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

test("an answer from another model stops the run, and nothing of it is kept", async () => {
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

test("an answer that cannot be used at all stops the run", async () => {
  const { claude, generate } = await prepared();
  const none: Reply = { result: { subtype: "error_max_structured_output_retries", is_error: true, structured_output: null } };
  await claude.plan({ replies: [none, none, none] });
  const result = await generate();
  assert.equal(result.code, 1);
  assert.match(result.err, /gave no translation that could be used: error_max_structured_output_retries/);
  assert.equal((await claude.calls()).length, 3);
});
