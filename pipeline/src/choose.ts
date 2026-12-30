import { constants } from "node:os";
import type { Readable, Writable } from "node:stream";
import { isCancel, MultiSelectPrompt } from "@clack/core";
import { limitOptions } from "@clack/prompts";
import { breakRow } from "./listing.ts";

export type Terminal = {
  stdin: Readable & { isTTY?: boolean };
  stdout: Writable & { isTTY?: boolean; columns?: number };
};

export type Option = { row: string; chosen: boolean; disabled: boolean };

const HELP = "Up and down to move, space to change, a for all, Enter to save, Escape to cancel";

/** Lets a person mark options in the terminal. Undefined when they cancel. */
export async function choose(options: Option[], { stdin, stdout }: Terminal): Promise<boolean[] | undefined> {
  const choices = options.map(({ row, disabled }, value) => ({ row, disabled, value }));
  const cancel = new AbortController();
  const prompt = new MultiSelectPrompt({
    options: choices,
    initialValues: choices.filter((_, i) => options[i]!.chosen).map(({ value }) => value),
    input: stdin,
    output: stdout,
    signal: cancel.signal,
    validate: (value) => (value?.length ? undefined : "Choose at least one section, or press Escape to leave."),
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
      return ["Which sections should be narrated?", HELP, "", ...lines, ...(this.state === "error" ? ["", this.error] : [])].join("\n");
    },
  });
  // Ctrl-D closes the input without telling the prompt, which would then wait forever.
  const onKey = (_: string, key?: { ctrl?: boolean; name?: string }) => {
    if (key?.ctrl && key.name === "d") cancel.abort();
  };
  stdin.on("keypress", onKey);
  const value = await withoutWrapping(stdout, () => prompt.prompt());
  stdin.off("keypress", onKey);
  if (isCancel(value) || !value) return undefined;
  return options.map((_, i) => value.includes(i));
}

const [WRAP_OFF, WRAP_ON, SHOW_CURSOR] = ["\x1b[?7l", "\x1b[?7h", "\x1b[?25h"];
const STOPS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/**
 * Keeps the terminal from wrapping lines by itself while something is drawn over and over. A terminal can give a character
 * more columns than expected, and one line more than expected would be left behind each time. The list breaks its own lines.
 */
async function withoutWrapping<Result>(stdout: Terminal["stdout"], work: () => Promise<Result>): Promise<Result> {
  // The prompt hides the cursor, and only shows it again when it ends by itself.
  const restore = () => stdout.write(WRAP_ON + SHOW_CURSOR);
  // Being stopped does not reach the end of this function, and by default it does not even count as an exit.
  const stop = (signal: (typeof STOPS)[number]) => process.exit(128 + constants.signals[signal]);
  process.once("exit", restore);
  for (const signal of STOPS) process.once(signal, stop);
  stdout.write(WRAP_OFF);
  try {
    return await work();
  } finally {
    restore();
    process.off("exit", restore);
    for (const signal of STOPS) process.off(signal, stop);
  }
}
