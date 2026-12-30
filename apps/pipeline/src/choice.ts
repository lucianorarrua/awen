import type { Section } from "./book.ts";
import type { Choice } from "./ports.ts";

/** Another copy of the Book can be divided differently: an answer holds when everything chosen in that stretch agrees. */
export function savedAnswer({ start, end }: Section, choice: Choice): boolean | undefined {
  const answers = new Set(choice.filter((section) => section.start < end && section.end > start).map(({ narrate }) => narrate));
  return answers.size === 1 ? answers.has(true) : undefined;
}
