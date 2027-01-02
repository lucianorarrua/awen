import assert from "node:assert/strict";
import { delimiter } from "node:path";
import { test } from "node:test";
import { claudeCode } from "../src/claude-code.ts";
import { formulaReaderWith } from "../src/formula-reader.ts";
import { Unavailable, type ToRead } from "../src/ports.ts";
import { fakeClaude } from "./fake-claude.ts";

const image = { data: Buffer.from("not really a PNG"), type: "png" } as const;
const request: ToRead = {
  book: "Tales",
  chapter: "One",
  formulas: [
    { before: "Let ", after: " be small.", image },
    { before: "Here ", after: " is small.", line: { text: "a<b2", scripts: [{ from: 3, to: 4, type: "sup" }] } },
  ],
};

async function prepared() {
  const claude = await fakeClaude();
  return { claude, reader: formulaReaderWith(claudeCode({ PATH: `${claude.folder}${delimiter}${process.env.PATH}` })) };
}

test("images go inside the message, each after its name, and nothing lets the model open a file", async () => {
  const { claude, reader } = await prepared();
  const { formulas, tokens } = await reader.read(request);
  assert.deepEqual(formulas, [{ isFormula: true, reading: "formula one" }, { isFormula: true, reading: "formula two" }]);
  assert.deepEqual(tokens, { input: 1100, output: 500 });
  const [call] = await claude.calls();
  assert.deepEqual(call!.input.formulas, [{ n: 1, context: "Let [formula 1] be small." }, { n: 2, context: "Here [formula 2] is small.", text: "a&lt;b<sup>2</sup>" }]);
  assert.deepEqual(call!.images, [{ type: "text", text: "Formula 1:" }, { type: "image", source: { type: "base64", media_type: "image/png", data: image.data.toString("base64") } }]);
  const { args } = call!;
  assert.equal(args[args.indexOf("--tools") + 1], "");
  for (const flag of ["-p", "--restricted", "--strict-mcp-config", "--verbose"]) assert.ok(args.includes(flag), flag);
  assert.deepEqual([args[args.indexOf("--input-format") + 1], args[args.indexOf("--output-format") + 1]], ["stream-json", "stream-json"]);
});

test("without images it is asked like any other question", async () => {
  const { claude, reader } = await prepared();
  await reader.read({ ...request, formulas: request.formulas.slice(1) });
  const [call] = await claude.calls();
  assert.deepEqual([call!.args.includes("--input-format"), call!.images], [false, []]);
});

test("what goes wrong with images is told as without them", async () => {
  const { claude, reader } = await prepared();
  const limit = { is_error: true, api_error_status: 429, result: "You've hit your session limit · resets 3:45pm", modelUsage: {} };
  const other = { modelUsage: { "claude-opus-5-6": { inputTokens: 1, outputTokens: 1, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 } } };
  await claude.plan({ replies: [{ result: limit }, { result: other }, { result: { type: "other" } }] });
  await assert.rejects(reader.read(request), (error) => error instanceof Unavailable && /resets 3:45pm/.test(error.message));
  await assert.rejects(reader.read(request), /claude-opus-5-6 answered/);
  await assert.rejects(reader.read(request), /gave no result/);
});
