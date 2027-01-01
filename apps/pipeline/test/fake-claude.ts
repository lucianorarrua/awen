import { chmod, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** What the fake does differently, one for each request in turn. An empty one answers well. */
export type Reply = {
  /** Fields that replace those of the result, such as an error. */
  result?: object;
  /** Replaces the answer to some formulas, by their number. Null leaves one out. */
  formulas?: Record<number, object | null>;
  /** Replaces the answer to some sentences, by their number. Null leaves one out. */
  sentences?: Record<number, object | null>;
};

/** `flagged` is a regular expression: no request gets an answer while it carries a text like that, even as context. */
export type Plan = { auth?: object; replies?: Reply[]; flagged?: string };

/**
 * Answers as Claude Code 2.1.358 does, with results written by hand in the shape of its own. It translates a text as the
 * same text between guillemets, and every word as itself in capitals. It reads each formula as "formula" and its number, in
 * words, and with images it prints a line for each thing that happens, as the real one does.
 */
const CLAUDE = `#!${process.execPath}
const { appendFileSync, existsSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const file = (name) => join(__dirname, name);
const args = process.argv.slice(2);
const plan = existsSync(file("plan.json")) ? JSON.parse(readFileSync(file("plan.json"), "utf8")) : {};
if (args[0] === "auth") {
  console.log(JSON.stringify(plan.auth ?? { loggedIn: true, authMethod: "claude.ai", email: "reader@example.com" }));
  process.exit(0);
}
const lines = args.includes("--input-format");
const typed = readFileSync(0, "utf8");
const content = lines ? JSON.parse(typed).message.content : [];
const input = lines ? content[0].text : typed;
const images = content.slice(1);
appendFileSync(file("calls.jsonl"), JSON.stringify({ args, input, images, env: process.env }) + "\\n");
const call = readFileSync(file("calls.jsonl"), "utf8").trim().split("\\n").length;
const reply = plan.replies?.[call - 1] ?? {};
const asked = JSON.parse(input);
const NUMBERS = "zero one two three four five six seven eight nine ten eleven twelve".split(" ");
const sentences = (asked.sentences ?? []).flatMap(({ n, text, words }) => {
  if (reply.sentences?.[n] === null) return [];
  const entries = (words ? words.split(" ") : []).map((pair) => {
    const [number, word] = pair.split(/:(.*)/);
    return [number, word, word.toUpperCase(), "/" + "ə" + "/"];
  });
  return [{ n, translation: "«" + text + "»", words: entries, ...reply.sentences?.[n] }];
});
const formulas = (asked.formulas ?? []).flatMap(({ n }) => (reply.formulas?.[n] === null ? [] : [{ n, kind: "formula", reading: "formula " + (NUMBERS[n] ?? "many"), ...reply.formulas?.[n] }]));
const carried = [...(asked.sentences ?? []).flatMap(({ text, before = [] }) => [text, ...before]), ...(asked.formulas ?? []).map(({ context }) => context)];
const flagged = plan.flagged && carried.some((text) => new RegExp(plan.flagged).test(text));
const model = args[args.indexOf("--model") + 1];
const result = {
  type: "result",
  subtype: "success",
  is_error: false,
  stop_reason: "end_turn",
  result: "",
  structured_output: asked.formulas ? { formulas } : { sentences },
  modelUsage: { [model]: { inputTokens: 10, outputTokens: 500, cacheReadInputTokens: 1000, cacheCreationInputTokens: 90 } },
  ...(flagged && { is_error: true, result: "API Error: the safeguards flagged this message", structured_output: null }),
  ...reply.result,
};
if (lines) for (const type of ["system", "assistant"]) console.log(JSON.stringify({ type, subtype: "init" }));
console.log(JSON.stringify(result));
process.exit(result.is_error ? 1 : 0);
`;

export type Call = {
  args: string[];
  input: {
    book: string;
    chapter: string;
    sentences: { n: number; text: string; words: string; before?: string[] }[];
    formulas: { n: number; context: string; text?: string }[];
  };
  /** The name of each one, and then the image. */
  images: { type: string; text?: string; source?: { type: string; media_type: string; data: string } }[];
  env: Record<string, string>;
};

export type FakeClaude = {
  /** The folder to put first in the PATH. */
  folder: string;
  plan(plan: Plan): Promise<void>;
  calls(): Promise<Call[]>;
};

export async function fakeClaude(): Promise<FakeClaude> {
  const folder = await mkdtemp(join(tmpdir(), "awen-claude-"));
  await writeFile(join(folder, "claude"), CLAUDE);
  await chmod(join(folder, "claude"), 0o755);
  return {
    folder,
    plan: (plan) => writeFile(join(folder, "plan.json"), JSON.stringify(plan)),
    async calls() {
      const log = await readFile(join(folder, "calls.jsonl"), "utf8").catch(() => "");
      return log.split("\n").filter(Boolean).map((line) => {
        const call = JSON.parse(line);
        return { ...call, input: JSON.parse(call.input) };
      });
    },
  };
}
