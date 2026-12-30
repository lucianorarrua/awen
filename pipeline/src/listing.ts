import type { Book, Section } from "./book.ts";
import type { Notices } from "./ports.ts";

const count = (amount: number, one: string): string => `${amount.toLocaleString("en")} ${one}${amount === 1 ? "" : "s"}`;
const NAMES = { footnotes: "footnote", images: "image", tables: "table", formulas: "formula" } as const;
const KINDS = Object.keys(NAMES) as (keyof Notices)[];

/** Such as `2 footnotes, 1 image`. */
const noticesOf = (notices: Notices): string => KINDS.filter((kind) => notices[kind]).map((kind) => count(notices[kind], NAMES[kind])).join(", ");

export const heading = ({ title, language }: Book): string => `${title}${language && ` (${language})`}`;

/** Lines up the word count, title and notices of each section. */
export function rowsOf(sections: Section[], width: number): string[] {
  const titles = sections.map(({ title }) => [...title]);
  const notices = sections.map((section) => noticesOf(section.notices));
  const room = width - 17 - Math.max(...notices.map(({ length }) => length));
  const titleWidth = Math.min(Math.max(...titles.map(({ length }) => length)), Math.max(room, 20));
  return sections.map(({ words }, i) => {
    const title = shorten(titles[i]!, titleWidth);
    return `${words.toLocaleString("en").padStart(7)}  ${title.join("")}${" ".repeat(titleWidth - title.length)}  ${notices[i]}`.trimEnd();
  });
}

/** Cuts the middle, because the parts of a long chapter often differ only at the end. */
const shorten = (title: string[], width: number): string[] => (title.length <= width ? title : [...title.slice(0, width - 9), "…", ...title.slice(-8)]);

export const summary = (chosen: Section[], all: Section[]): string =>
  `${chosen.length} of ${count(all.length, "section")}, ${count(chosen.reduce((sum, { words }) => sum + words, 0), "word")}`;

export function warnings(sections: Section[]): string {
  const total = (kind: keyof Notices) => sections.reduce((sum, { notices }) => sum + notices[kind], 0);
  const [footnotes, images, tables, formulas] = KINDS.map(total) as [number, number, number, number];
  const be = (amount: number) => (amount === 1 ? "is" : "are");
  const lines = [
    footnotes && `${count(footnotes, "footnote")} ${be(footnotes)} skipped.`,
    images && `${count(images, "image")} ${be(images)} not read aloud, and neither are captions.`,
    tables && `${count(tables, "table")} ${be(tables)} not read aloud.`,
    formulas && `${count(formulas, "formula")} ${be(formulas)} not read aloud. Sentences around them will have gaps.`,
  ].filter(Boolean);
  return lines.length ? `\nWarnings\n${lines.map((line) => `  ${line}\n`).join("")}` : "";
}
