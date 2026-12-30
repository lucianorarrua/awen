import { toBook, type Section } from "./book.ts";
import { choose, type Terminal } from "./choose.ts";
import { heading, rowsOf, summary, warnings } from "./listing.ts";
import { UnreadableBook, type BookReader, type Choice, type Progress } from "./ports.ts";

const CANCELLED = 130;

/** Shows a book's sections and keeps which ones to narrate. Without a terminal it only shows them. */
export async function inspect(path: string, { reader, progress }: { reader: BookReader; progress: Progress }, terminal: Terminal): Promise<number> {
  const { stdin, stdout } = terminal;
  const content = await reader.read(path);
  const book = toBook(content);
  const { sections } = book;
  if (sections.every(({ words }) => !words)) throw new UnreadableBook("no-text");
  await progress.saveBook(book);

  const saved = await progress.loadChoice(book.fingerprint);
  const remembered = sections.map((section) => (saved ? savedAnswer(section, saved) : undefined));
  const narrated = sections.map(({ words }, i) => words > 0 && (remembered[i] ?? content.sections[i]!.narrate));
  const unsettled = saved ? sections.filter(({ words }, i) => words && remembered[i] === undefined).length : 0;
  const changed = unsettled
    ? `\n${unsettled} ${unsettled === 1 ? "section is" : "sections are"} divided differently than when you chose, so the proposal is shown there. Please check.\n`
    : "";

  stdout.write(`${heading(book)}\n`);
  const rows = rowsOf(sections, stdout.columns ?? 140);

  if (!stdin.isTTY || !stdout.isTTY) {
    stdout.write(`\n${rows.map((row, i) => `  [${narrated[i] ? "x" : " "}] ${row}\n`).join("")}\n`);
    const kept = unsettled ? "This is your saved choice, with the proposal where it no longer fits." : "This is your saved choice.";
    const origin = saved ? kept : "This is a proposal: run this in a terminal to change and save it.";
    stdout.write(`${summary(sections.filter((_, i) => narrated[i]), sections)}. ${origin}\n${changed}${warnings(sections)}`);
    return 0;
  }

  stdout.write(`${warnings(sections)}${changed}\n`);
  const answer = await choose(rows.map((row, i) => ({ row, chosen: narrated[i]!, disabled: !sections[i]!.words })), terminal);
  if (!answer) {
    stdout.write("Nothing changed.\n");
    return CANCELLED;
  }
  const choice = sections.flatMap(({ title, start, end, words }, i) => (words ? [{ title, start, end, narrate: answer[i]! }] : []));
  await progress.saveChoice(book.fingerprint, choice);
  stdout.write(`Saved. ${summary(sections.filter((_, i) => answer[i]), sections)} will be narrated.\n`);
  return 0;
}

/** Another copy of the Book can be divided differently: an answer holds when everything chosen in that stretch agrees. */
function savedAnswer({ start, end }: Section, choice: Choice): boolean | undefined {
  const answers = new Set(choice.filter((section) => section.start < end && section.end > start).map(({ narrate }) => narrate));
  return answers.size === 1 ? answers.has(true) : undefined;
}
