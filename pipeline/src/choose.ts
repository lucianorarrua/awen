import type { Readable, Writable } from "node:stream";
import { isCancel, MultiSelectPrompt } from "@clack/core";
import { limitOptions } from "@clack/prompts";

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
        style: ({ row, disabled, value }, active) => `${active ? "❯" : " "} ${disabled ? " " : chosen.has(value) ? "◼" : "◻"} ${row}`,
      });
      return ["Which sections should be narrated?", HELP, "", ...lines, ...(this.state === "error" ? ["", this.error] : [])].join("\n");
    },
  });
  // Ctrl-D closes the input without telling the prompt, which would then wait forever.
  const onKey = (_: string, key?: { ctrl?: boolean; name?: string }) => {
    if (key?.ctrl && key.name === "d") cancel.abort();
  };
  stdin.on("keypress", onKey);
  const value = await prompt.prompt();
  stdin.off("keypress", onKey);
  if (isCancel(value) || !value) return undefined;
  return options.map((_, i) => value.includes(i));
}
