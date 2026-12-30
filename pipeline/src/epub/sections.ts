import { hasChildren, isTag, isText, type ChildNode, type Element } from "domhandler";
import { countWords, readableText } from "../book.ts";
import { leavesOutItsParts, narrateByName, plain } from "../names.ts";
import { UNREAD_KINDS, type Run, type SectionContent } from "../ports.ts";
import { blockOf, childElements, elements, findAll, holds, holdsBlocks, isBlock, nameOf, textOf, typesOf } from "./markup.ts";
import { findNotes, isSingleNote } from "./notes.ts";
import type { ContentsEntry, Package, Page } from "./package.ts";

const SKIPPED = new Set("head script style template svg img audio video object iframe nav rt rp annotation annotation-xml".split(" "));
const NARRATED_TYPES = new Set("chapter part volume prologue epilogue foreword preface introduction afterword dedication epigraph".split(" "));
const LEFT_OUT_TYPES = new Set(
  "cover titlepage halftitlepage copyright-page imprint imprimatur toc loi lot index colophon endnotes footnotes rearnotes acknowledgments acknowledgements appendix glossary bibliography".split(" "),
);

/** A title page is shorter than this many words. */
const TITLE_PAGE = 200;
/** Text before the first contents entry is a title or copyright page when it is shorter than this many words. */
const FRONT_MATTER = 500;

type Draft = SectionContent & {
  page: Page;
  entry: ContentsEntry | undefined;
  /** What the markup says about narrating it. */
  type: boolean | undefined;
  /** Never joined to the section before it. */
  apart: boolean;
  /** Set for a list that the contents do not mention: a heading of this rank or higher ends it. */
  endsAtRank: number | undefined;
  startsWithHeading: boolean;
  links: { count: number; text: string };
};

function narrateByType(element: Element): boolean | undefined {
  if (isGutenbergNotice(element)) return false;
  const types = typesOf(element);
  if (types.some((type) => LEFT_OUT_TYPES.has(type))) return false;
  return types.some((type) => NARRATED_TYPES.has(type)) || undefined;
}

const isGutenbergNotice = (element: Element): boolean => /^pg-(header|footer)$/.test(element.attribs.id ?? "");

const rankOf = (element: Element): number | undefined => Number(/^h([1-6])$/.exec(nameOf(element))?.[1]) || undefined;

/** Splits the pages into sections: at every contents entry, and where the contents forgot one. */
export function splitSections(book: Package): SectionContent[] {
  return joinDrafts(draftSections(book), book).map(({ title, narrate, blocks, unread }) => ({ title, narrate, blocks, unread }));
}

function draftSections(book: Package): Draft[] {
  const pageEntries = new Map<string, ContentsEntry>();
  const entries = new Map<Element, ContentsEntry>();
  for (const entry of book.contents) {
    const page = book.pages.find(({ path }) => path === entry.page);
    const element = page?.ids.get(entry.id);
    if (!element || holds(element, page!.body)) {
      if (!pageEntries.has(entry.page)) pageEntries.set(entry.page, entry);
      continue;
    }
    const block = blockOf(element);
    const start = block && !holdsBlocks(block) ? block : element;
    if (!entries.has(start)) entries.set(start, entry);
  }

  const notes = findNotes(book);
  const called = new Set(notes.marks.values());
  const counted = new Set<Element>();
  const drafts: Draft[] = [];
  let runs: Run[] = [];
  let heading = false;

  const current = (): Draft => drafts.at(-1)!;
  const flush = () => {
    if (runs.some((run) => run.text.trim())) {
      if (!current().blocks.length) current().startsWithHeading = heading;
      current().blocks.push(runs);
    }
    runs = [];
  };
  const open = (page: Page, start: Partial<Draft>) => {
    flush();
    const last = drafts.at(-1);
    if (last && last.page === page && !last.entry && !last.blocks.length) {
      Object.assign(last, start, { type: start.type ?? last.type });
      return;
    }
    drafts.push({
      page,
      title: "",
      narrate: true,
      blocks: [],
      unread: { footnotes: 0, images: 0, tables: 0, formulas: 0 },
      entry: undefined,
      type: undefined,
      apart: false,
      endsAtRank: undefined,
      startsWithHeading: false,
      links: { count: 0, text: "" },
      ...start,
    });
  };

  for (const page of book.pages) {
    const walk = (node: ChildNode, inherited: { silent: boolean; type: boolean | undefined; link: boolean }) => {
      if (isText(node)) {
        runs.push({ text: node.data, silent: inherited.silent });
        if (inherited.link) current().links.text += node.data;
        return;
      }
      if (!hasChildren(node)) return;
      if (!isTag(node)) {
        for (const child of node.children) walk(child, inherited);
        return;
      }

      const name = nameOf(node);
      const block = isBlock(node);
      const rank = rankOf(node);
      const type = narrateByType(node) ?? inherited.type;
      if (block) flush();

      const entry = entries.get(node);
      const gutenberg = isGutenbergNotice(node);
      if (entry) open(page, { entry, type });
      else if (gutenberg) open(page, { title: `Project Gutenberg ${node.attribs.id!.slice(3)}`, type, apart: true });
      else if (block && (!current().entry || current().blocks.length)) {
        const named = nameOfUnlisted(node, rank);
        if (named !== undefined) open(page, { type: type ?? named, apart: true, endsAtRank: named ? undefined : (rank ?? 6) });
        else if (rank && current().blocks.length && rank <= (current().endsAtRank ?? 0)) open(page, { type, apart: true });
      }

      const unread = current().unread;
      const dataTable = name === "table" && isDataTable(node);
      if (dataTable && !inherited.silent) unread.tables++;
      if (isFormula(node)) unread.formulas++;
      else if ((name === "img" || name === "svg") && node.attribs.role !== "presentation") unread.images++;
      const note = notes.marks.get(node);
      if (note && !counted.has(note)) {
        counted.add(note);
        unread.footnotes++;
      }
      const isNote = notes.bodies.has(node);
      if (isNote && !called.has(node) && isSingleNote(node, notes)) unread.footnotes++;

      if (SKIPPED.has(name)) return;
      if (name === "br") {
        runs.push({ text: "\n", silent: inherited.silent });
        return;
      }
      const silent = inherited.silent || dataTable || isNote || note !== undefined || isSilent(node);
      const link = name === "a" && Boolean(node.attribs.href) && !/^[a-z]+:/i.test(node.attribs.href!);
      if (link) current().links.count++;
      if (rank) heading = true;
      for (const child of node.children) walk(child, { silent, type, link: inherited.link || link });
      if (block) flush();
      if (rank) heading = false;
      if (gutenberg) open(page, { apart: true });
    };

    open(page, { entry: pageEntries.get(page.path), type: leadingType(page) });
    const type = isTag(page.body) ? narrateByType(page.body) : undefined;
    for (const child of page.body.children) walk(child, { silent: false, type, link: false });
    flush();
  }
  return drafts;
}

/** Text that belongs to the Book but makes no sense read aloud. */
const isSilent = (element: Element): boolean =>
  ["math", "figcaption"].includes(nameOf(element)) || typesOf(element).includes("pagebreak") || /(^|\s)pagenum(\s|$)/i.test(element.attribs.class ?? "");

const isFormula = (element: Element): boolean =>
  nameOf(element) === "math" || (nameOf(element) === "img" && (element.attribs["data-tex"] !== undefined || element.attribs.role === "math"));

/** Tables are also used to place text on the page: those have one column, or hold headings. */
function isDataTable(table: Element): boolean {
  if (table.attribs.role === "presentation" || [...elements(table)].some(rankOf)) return false;
  const rows = findAll(table, "tr").filter((row) => {
    let parent = row.parent as Element;
    while (nameOf(parent) !== "table") parent = parent.parent as Element;
    return parent === table;
  });
  return rows.some((row) => childElements(row).filter(textOf).length > 1);
}

/** What the outermost markup of a page says, looking only at what wraps its start. */
function leadingType(page: Page): boolean | undefined {
  let element = isTag(page.body) ? page.body : childElements(page.body)[0];
  while (element) {
    const type = narrateByType(element);
    if (type !== undefined) return type;
    element = childElements(element)[0];
  }
  return undefined;
}

/** Recognizes a preface, a contents page and the like that the contents do not mention. */
function nameOfUnlisted(element: Element, rank: number | undefined): boolean | undefined {
  const text = textOf(element);
  if (text.length > 80 || holdsBlocks(element)) return undefined;
  if (rank && rank <= 2) return narrateByName(text);
  return /^((table of )?contents|transcribers? notes?)$/.test(plain(text)) ? false : undefined;
}

const spokenText = (draft: SectionContent): string => draft.blocks.map(readableText).join("\n");
const firstLine = (draft: Draft): string => (draft.blocks[0] ? readableText(draft.blocks[0].map((run) => ({ ...run, silent: false }))) : "");

function joinDrafts(drafts: Draft[], book: Package): Draft[] {
  const sections: Draft[] = [];
  let listed = false;
  for (const draft of drafts) {
    const { entry, page, blocks, unread } = draft;
    const previous = sections.at(-1);
    if (entry) listed = true;
    else if (!blocks.length && !unread.images) continue;

    const joins =
      previous &&
      listed &&
      !entry &&
      !draft.apart &&
      !page.auxiliary &&
      !previous.page.auxiliary &&
      (draft.type ?? narrateByName(firstLine(draft))) === undefined &&
      (previous.narrate || !draft.startsWithHeading);
    if (joins) {
      previous.blocks.push(...blocks);
      for (const kind of UNREAD_KINDS) previous.unread[kind] += unread[kind];
      continue;
    }
    draft.title ||= entry?.title || shorten(firstLine(draft)) || (sections.length ? "Images" : "Cover");
    draft.narrate = propose(draft, book, !listed && book.contents.length > 0);
    sections.push(draft);
  }
  return sections;
}

function propose(draft: Draft, book: Package, beforeContents: boolean): boolean {
  if (draft.page.auxiliary) return false;
  if (draft.type !== undefined) return draft.type;
  const named = narrateByName(draft.title);
  if (named !== undefined) return named;
  for (let parent = draft.entry?.parent; parent; parent = parent.parent) if (leavesOutItsParts(parent.title)) return false;
  const words = countWords(spokenText(draft));
  if (draft.links.count >= 10 && countWords(draft.links.text) * 2 > words) return false;
  if (words < TITLE_PAGE && namesBook(draft.title, book)) return false;
  return !(beforeContents && words < FRONT_MATTER);
}

function namesBook(sectionTitle: string, book: Package): boolean {
  const [section, title, author] = [plain(sectionTitle), plain(book.title), plain(book.author)];
  const has = (text: string, part: string) => part.length >= 4 && ` ${text} `.includes(` ${part} `);
  return has(section, title) || has(section, author) || (section.length >= 4 && `${title} `.startsWith(`${section} `));
}

function shorten(text: string): string {
  const letters = [...text];
  return letters.length > 50 ? `${letters.slice(0, 49).join("").trimEnd()}…` : text;
}
