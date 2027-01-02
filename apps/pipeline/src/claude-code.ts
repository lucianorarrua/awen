import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import type { Environment } from "./opus.ts";
import { Refusal, Unavailable, UnusableAnswer, type Image, type LanguageModel, type NamedImage, type Question, type Tokens } from "./ports.ts";

/** The full name: an alias may stand for any version, so nothing could tell whether the right model answered. */
const MODEL = "claude-sonnet-5-6";
/** How long one answer may take. */
const TIMEOUT_MS = 10 * 60_000;
const SIGN_IN = "Run `claude`, then /logout and /login with the account of your subscription.";

type Run = { code: number | null; stdout: string; stderr: string };

/** What `claude -p --output-format json` prints, and `stream-json` in a line of its own. */
type Result = {
  subtype: string;
  is_error: boolean;
  api_error_status?: number | null;
  stop_reason?: string | null;
  result?: string;
  structured_output?: unknown;
  modelUsage?: Record<string, { inputTokens: number; outputTokens: number; cacheReadInputTokens: number; cacheCreationInputTokens: number }>;
};

/**
 * The environment `claude` runs with: without the keys of any provider, nor the variables that change how Claude Code
 * authenticates or which model it calls (`ANTHROPIC_API_KEY` would bill the API with no notice), except the two that
 * choose which subscription login it uses.
 */
function subscriptionEnv(env: Environment): Environment {
  const kept = Object.entries(env).filter(([name]) => !/^(ANTHROPIC_|CLAUDE)|_API_KEY$/.test(name) || name === "CLAUDE_CONFIG_DIR" || name === "CLAUDE_CODE_OAUTH_TOKEN");
  return {
    ...Object.fromEntries(kept),
    // Where the Console sign-ins are: with none to find, an expired login fails instead of billing one's organization.
    ANTHROPIC_CONFIG_DIR: "/dev/null",
    // A book is other people's text: an "@path" in it must not put a local file in the prompt.
    CLAUDE_CODE_DISABLE_ATTACHMENTS: "1",
    CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1",
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
  };
}

/** Claude through Claude Code (`claude -p`), on the subscription it is signed in with instead of an API key. See ADR 0004. */
export function claudeCode(env: Environment): LanguageModel {
  const running = new Set<() => void>();

  const run = (args: string[], input: string) =>
    new Promise<Run>((resolve, reject) => {
      // Away from any project, whose settings and instructions it would take.
      const child = spawn("claude", args, { cwd: tmpdir(), env: subscriptionEnv(env) });
      const kill = () => child.kill("SIGKILL");
      running.add(kill);
      let [stdout, stderr, timedOut] = ["", "", false];
      const timer = setTimeout(() => {
        timedOut = true;
        kill();
      }, TIMEOUT_MS);
      const done = () => {
        clearTimeout(timer);
        running.delete(kill);
      };
      child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
      child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
      child.on("error", (error: NodeJS.ErrnoException) => {
        done();
        reject(error.code === "ENOENT" ? new Refusal("Claude Code is not installed: there is no `claude` command. Install it, run `claude`, and then /login with the account of your subscription.") : error);
      });
      child.on("close", (code) => {
        done();
        if (timedOut) reject(new Refusal(`Claude Code did not answer in ${TIMEOUT_MS / 60_000} minutes.`));
        else resolve({ code, stdout, stderr });
      });
      // It may exit without reading its input; how it exited says why.
      child.stdin.on("error", () => {});
      child.stdin.end(input);
    });

  return {
    id: `claude-code/${MODEL}`,
    notice: `What it is given is sent to Anthropic, with Claude Code (${MODEL}). This uses the limit of your plan, and costs money if usage credits are turned on in your account.`,
    /** The environment cannot rule out the key that `/login` keeps for a Console account, which bills the API. */
    async check() {
      const answer = await run(["auth", "status"], "");
      const reason = offSubscription(answer);
      if (reason) throw new Refusal(`awen only asks Claude Code when it is on a subscription, and ${reason}. ${SIGN_IN}`);
    },
    async ask({ instructions, input, images, schema }: Question) {
      const answer = await run(
        [
          ...["-p", "--model", MODEL, "--effort", "low"],
          ...["--tools", "", "--restricted", "--strict-mcp-config", "--no-session-persistence"],
          // Otherwise a text its safeguards flag would be answered by another model.
          ...["--settings", JSON.stringify({ switchModelsOnFlag: false })],
          ...["--system-prompt", instructions, "--json-schema", JSON.stringify(schema)],
          ...["--output-format", ...(images ? ["stream-json", "--input-format", "stream-json", "--verbose"] : ["json"])],
        ],
        images ? messageWith(input, images) : input,
      );
      return read(images ? { ...answer, stdout: resultIn(answer.stdout) } : answer);
    },
    close() {
      for (const kill of running) kill();
    },
  };
}

const MEDIA = { jpg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp" } as const satisfies Record<Image["type"], string>;

/** A message as `--input-format stream-json` takes it. The images go in it: with no tools, it could not open a file. */
function messageWith(input: string, images: NamedImage[]): string {
  const content = [
    { type: "text", text: input },
    ...images.flatMap(({ name, image }) => [
      { type: "text", text: name },
      { type: "image", source: { type: "base64", media_type: MEDIA[image.type], data: image.data.toString("base64") } },
    ]),
  ];
  return `${JSON.stringify({ type: "user", message: { role: "user", content }, parent_tool_use_id: null })}\n`;
}

/** The last line that is a result, among those of everything that happened. All of it when there is none, to say what it was. */
function resultIn(stdout: string): string {
  const isResult = (line: string) => {
    try {
      return (JSON.parse(line) as { type?: unknown } | null)?.type === "result";
    } catch {
      return false;
    }
  };
  return stdout.split("\n").findLast(isResult) ?? stdout;
}

/** Why it would not use a subscription, from what `claude auth status` printed. Undefined when it would. */
function offSubscription({ code, stdout }: Run): string | undefined {
  let status: { authMethod?: unknown; apiKeySource?: unknown } | null | undefined;
  try {
    status = JSON.parse(stdout);
  } catch {
    status = undefined;
  }
  // What it printed is never shown, since it may name the account.
  if (typeof status?.authMethod !== "string") return `\`claude auth status\` gave no answer that can be read (exit code ${code})`;
  if (status.apiKeySource) return "it holds an API key, which could be billed";
  if (status.authMethod === "none") return "it is not logged in";
  if (status.authMethod !== "claude.ai" && status.authMethod !== "oauth_token") return `it is signed in with "${status.authMethod}"`;
  return undefined;
}

function read({ code, stdout, stderr }: Run): { answer: unknown; tokens: Tokens } {
  let result: Result;
  try {
    result = JSON.parse(stdout) as Result;
    if (typeof result?.subtype !== "string") throw new Error("not a result");
  } catch {
    throw new Refusal(`Claude Code gave no result (exit code ${code}): ${(stderr || stdout).trim().slice(0, 500)}`);
  }
  const { is_error, subtype, api_error_status, stop_reason, result: said = "", structured_output, modelUsage = {} } = result;
  const other = Object.keys(modelUsage).find((used) => used !== MODEL);
  if (other) throw new Unavailable(`Claude Code was asked for ${MODEL} but ${other} answered: your organization may restrict it. Nothing it said was kept.`);
  const used = Object.values(modelUsage);
  const tokens = {
    input: used.reduce((sum, u) => sum + u.inputTokens + u.cacheReadInputTokens + u.cacheCreationInputTokens, 0),
    output: used.reduce((sum, u) => sum + u.outputTokens, 0),
  };
  if (is_error && (api_error_status === 429 || /hit your .*limit|usage limit reached/i.test(said))) {
    throw new Unavailable(`Claude Code reached a limit of your plan: ${said}. Run the same command again once it renews: what it already answered is kept.`);
  }
  if (subtype === "error_max_structured_output_retries" || stop_reason === "refusal" || (is_error && /safeguards flagged|Usage Policy|content filtering|output token maximum/.test(said))) {
    throw new UnusableAnswer(said || subtype, tokens);
  }
  if (is_error && (api_error_status === 401 || /not logged in|\/login\b/i.test(said))) throw new Unavailable(`Claude Code is not signed in any more: ${said || subtype}. ${SIGN_IN}`);
  if (is_error) throw new Refusal(`Claude Code stopped answering: ${said || subtype}.`);
  if (!used.length) throw new Refusal(`Claude Code did not say which model answered, so it may not be ${MODEL}.`);
  if (!structured_output) throw new UnusableAnswer("no structured answer", tokens);
  return { answer: structured_output, tokens };
}
