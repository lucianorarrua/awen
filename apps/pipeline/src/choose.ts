import type { Readable, Writable } from "node:stream";
import { isCancel, MultiSelectPrompt } from "@clack/core";
import { limitOptions } from "@clack/prompts";
import { cleaningUp } from "./cleanup.ts";
import { breakRow } from "./listing.ts";

export type Terminal = {
  stdin: Readable & { isTTY?: boolean };
  stdout: Writable & { isTTY?: boolean; columns?: number };
};

/** The exit code of a command when the person cancels. */
export const CANCELLED = 130;

export type Option = { row: string; chosen: boolean; disabled: boolean };

/** Lets a person mark options in the terminal. Undefined when they cancel. */
export async function choose(options: Option[], { question, enter, one }: { question: string; enter: string; one: string }, { stdin, stdout }: Terminal): Promise<boolean[] | undefined> {
  const choices = options.map(({ row, disabled }, value) => ({ row, disabled, value }));
  const cancel = new AbortController();
  const prompt = new MultiSelectPrompt({
    options: choices,
    initialValues: choices.filter((_, i) => options[i]!.chosen).map(({ value }) => value),
    input: stdin,
    output: stdout,
    signal: cancel.signal,
    validate: (value) => (value?.length ? undefined : `Choose at least one ${one}, or press Escape to leave.`),
    render() {
      // Nothing stays on screen afterwards: repeating every chosen section would push the result out of view.
      if (this.state === "submit" || this.state === "cancel") return "";
      const chosen = new Set(this.value);
      const lines = limitOptions({
        options: choices,
        cursor: this.cursor,
        output: stdout,
        rowPadding: 6,
        style: ({ row, disabled, value }, active) => breakRow(`${active ? "❯" : " "} ${disabled ? " " : chosen.has(value) ? "◼" : "◻"} ${row}`, stdout.columns ?? 80),
      });
      return [question, `Up and down to move, space to change, a for all, Enter to ${enter}, Escape to cancel`, "", ...lines, ...(this.state === "error" ? ["", this.error] : [])].join("\n");
    },
  });
  const value = await untilClosed(stdin, cancel, () => withoutWrapping(stdout, () => prompt.prompt()));
  if (isCancel(value) || !value) return undefined;
  return options.map((_, i) => value.includes(i));
}

/** Ctrl-D closes the input without telling the prompt, which would then wait forever. */
export async function untilClosed<Result>(stdin: Terminal["stdin"], cancel: AbortController, prompt: () => Promise<Result>): Promise<Result> {
  const onKey = (_: string, key?: { ctrl?: boolean; name?: string }) => {
    if (key?.ctrl && key.name === "d") cancel.abort();
  };
  stdin.on("keypress", onKey);
  const answer = await prompt();
  stdin.off("keypress", onKey);
  return answer;
}

const [WRAP_OFF, WRAP_ON, SHOW_CURSOR] = ["\x1b[?7l", "\x1b[?7h", "\x1b[?25h"];

/**
 * Keeps the terminal from wrapping lines by itself while something is drawn over and over. A terminal can give a character
 * more columns than expected, and one line more than expected would be left behind each time. The list breaks its own lines.
 */
async function withoutWrapping<Result>(stdout: Terminal["stdout"], work: () => Promise<Result>): Promise<Result> {
  stdout.write(WRAP_OFF);
  // The prompt hides the cursor, and only shows it again when it ends by itself.
  return cleaningUp(() => stdout.write(WRAP_ON + SHOW_CURSOR), work);
}
