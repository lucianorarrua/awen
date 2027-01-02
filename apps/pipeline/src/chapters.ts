import { type Book, type Section } from "./book.ts";
import { asRanges, numbersIn, type Chapters } from "./chapter-numbers.ts";
import { savedAnswer } from "./choice.ts";
import { choose, type Terminal } from "./choose.ts";
import { languageTag } from "./language.ts";
import { heading, rowsOf } from "./listing.ts";
import { Refusal, type BookContent, type Progress } from "./ports.ts";

/** The numbers of the chapters that were asked for, or chosen in the terminal. Without one, they are only listed. */
export async function chaptersAsked(
  book: Book,
  narrated: Section[],
  asked: Chapters | undefined,
  { question, enter, command }: { question: string; enter: string; command: string },
  terminal: Terminal,
): Promise<number[] | "listed" | "cancelled"> {
  const { stdin, stdout } = terminal;
  if (asked) return numbersIn(asked, narrated.length);
  const rows = rowsOf(narrated, (stdout.columns ?? 140) - 6).map((row, i) => `${`${i + 1}`.padStart(4)}  ${row}`);
  stdout.write(`${heading(book)}\n\n`);
  if (!stdin.isTTY || !stdout.isTTY) {
    stdout.write(`${rows.join("\n")}\n\nSay which chapters to ${command}, such as --chapters 1 or --chapters 1,3-5, or --chapters all.\n`);
    return "listed";
  }
  const answer = await choose(rows.map((row) => ({ row, chosen: false, disabled: false })), { question, enter, one: "chapter" }, terminal);
  return answer ? answer.flatMap((chosen, i) => (chosen ? [i + 1] : [])) : "cancelled";
}

export function languageOf(content: BookContent, asked: string | undefined): string {
  const language = asked ?? languageTag(content.language);
  if (!language) throw new Refusal("The book does not say what language it is in, or not in a way that awen understands. Say it with --language, such as --language en.");
  return language;
}

/** The sections that the person chose to narrate, which are the chapters. */
export async function chosenBefore({ fingerprint, sections }: Book, progress: Progress, path: string): Promise<Section[]> {
  const choice = await progress.loadChoice(fingerprint);
  const answers = sections.map((section) => (section.words ? choice && savedAnswer(section, choice) : false));
  const chapters = sections.filter((_, i) => answers[i]);
  if (choice && chapters.length && !answers.includes(undefined)) return chapters;
  const reason = choice ? "This copy of the book is divided differently than when you chose what to narrate. Check it" : "Choose what to narrate";
  throw new Refusal(`${reason} first, in a terminal, with: awen inspect ${quoted(path)}`);
}

/** A path as it can be pasted in a shell. */
export const quoted = (path: string): string => (/^[\w@%+=:,./-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`);

/** The command to check the formulas of some chapters. */
export function commandToReview(path: string, numbers: number[], count: number, language: string | undefined): string {
  return `awen formulas ${quoted(path)} --chapters ${numbers.length === count ? "all" : asRanges(numbers)}${language ? ` --language ${quoted(language)}` : ""}`;
}
