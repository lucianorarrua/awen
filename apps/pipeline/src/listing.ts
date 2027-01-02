import stringWidth from "fast-string-width";
import { visibleCharacters, type Book, type Section } from "./book.ts";
import { UNREAD_KINDS, type Unread, type UnreadKind } from "./ports.ts";

const count = (amount: number, one: string): string => `${amount.toLocaleString("en")} ${one}${amount === 1 ? "" : "s"}`;
const NAMES = { footnotes: "footnote", images: "image", tables: "table", formulas: "formula" } as const satisfies Record<UnreadKind, string>;

/** What joins emoji into one, or changes their color or style. Terminals do not agree on how wide the result is. */
const EMOJI_JOINERS = /(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F])\u200D(?=\p{Extended_Pictographic})|(?<=\p{Emoji_Modifier_Base})\p{Emoji_Modifier}|\uFE0F/gu;

/**
 * Text from a book as it is shown in the terminal: without the characters that could take it over, change the direction
 * of what it shows or take a different width in each one, and with its letters composed.
 */
export const printable = (text: string): string =>
  text
    .replace(/[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu, "")
    .replace(EMOJI_JOINERS, "")
    .normalize("NFC");

/** Such as `2 footnotes, 1 image`. */
const unreadOf = (unread: Unread): string => UNREAD_KINDS.filter((kind) => unread[kind]).map((kind) => count(unread[kind], NAMES[kind])).join(", ");

export const heading = ({ title, language }: Book): string => printable(`${title}${language && ` (${language})`}`);

/** Lines up the word count, title and unread of each section. */
export function rowsOf(sections: Section[], width: number): string[] {
  const titles = sections.map(({ title }) => charactersOf(printable(title)));
  const unread = sections.map((section) => unreadOf(section.unread));
  const room = width - 17 - Math.max(...unread.map(({ length }) => length));
  const titleWidth = Math.min(Math.max(...titles.map(widthOf)), Math.max(room, 20));
  return sections.map(({ words }, i) => {
    const title = shorten(titles[i]!, titleWidth);
    return `${words.toLocaleString("en").padStart(7)}  ${title.map(({ text }) => text).join("")}${" ".repeat(titleWidth - widthOf(title))}  ${unread[i]}`.trimEnd();
  });
}

/** What a person sees as one character, and how many columns it takes. */
type Character = { text: string; width: number };
const charactersOf = (text: string): Character[] => visibleCharacters(text).map((character) => ({ text: character, width: widthOnScreen(character) }));
/** Vowel signs such as those of Hindi take a column of their own in a terminal, but the library gives them none. */
const widthOnScreen = (text: string): number => stringWidth(text) + (text.match(/\p{Mc}/gu) ?? []).filter((mark) => !stringWidth(mark)).length;
const widthOf = (characters: Character[]): number => characters.reduce((sum, { width }) => sum + width, 0);

/** As many characters from the start as fit in a width. */
function fitting(characters: Character[], width: number): Character[] {
  let used = 0;
  const end = characters.findIndex((character) => (used += character.width) > width);
  return end < 0 ? characters : characters.slice(0, end);
}

/** Breaks a row at its spaces where the terminal ends, when it has signs that the library which draws the list would not count. */
export function breakRow(row: string, columns: number): string {
  if (widthOnScreen(row) === stringWidth(row)) return row;
  const lines = [""];
  for (const word of row.split(/(?<= )/)) {
    if (widthOnScreen(lines.at(-1)! + word.trimEnd()) > columns) lines.push("");
    lines[lines.length - 1] += word;
  }
  return lines.map((line) => line.trimEnd()).join("\n");
}

/** Cuts the middle, because the parts of a long chapter often differ only at the end. */
function shorten(title: Character[], width: number): Character[] {
  if (widthOf(title) <= width) return title;
  const end = fitting(title.toReversed(), 8).reverse();
  return [...fitting(title, width - 9), { text: "…", width: 1 }, ...end];
}

export const summary = (chosen: Section[], all: Section[]): string =>
  `${chosen.length} of ${count(all.length, "section")}, ${count(chosen.reduce((sum, { words }) => sum + words, 0), "word")}`;

export function warnings(sections: Section[]): string {
  const total = (kind: UnreadKind) => sections.reduce((sum, { unread }) => sum + unread[kind], 0);
  const [footnotes, images, tables, formulas] = [total("footnotes"), total("images"), total("tables"), total("formulas")];
  const be = (amount: number) => (amount === 1 ? "is" : "are");
  const lines = [
    footnotes && `${count(footnotes, "footnote")} ${be(footnotes)} skipped.`,
    images && `${count(images, "image")} ${be(images)} not read aloud, and neither are captions.`,
    tables && `${count(tables, "table")} ${be(tables)} not read aloud.`,
    formulas && `${count(formulas, "formula")} ${be(formulas)} read aloud once you check how, with awen formulas. Any that cannot be shown leaves a gap.`,
  ].filter(Boolean);
  return lines.length ? `\nWarnings\n${lines.map((line) => `  ${line}\n`).join("")}` : "";
}
