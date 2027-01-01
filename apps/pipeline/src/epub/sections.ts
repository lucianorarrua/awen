import { hasChildren, isTag, isText, type ChildNode, type Element } from "domhandler";
import { countWords, joinLines, lineOf, readableText, visibleCharacters } from "../book.ts";
import { isOpening, leavesOutNested, narrateByName, plain } from "../names.ts";
import { UNREAD_KINDS, type Formula, type Illustration, type Picture, type Run, type SectionContent } from "../ports.ts";
import { formulaOf, isFormulaImage, mathRuns, pictureOf, scriptOf, shownText, tableOf } from "./illustrations.ts";
import { blockOf, childElements, cleanText, elements, hasScheme, holds, holdsBlocks, holdsText, isBlock, nameOf, rowsOf, textOf, typesOf } from "./markup.ts";
import { findNotes, isSingleNote } from "./notes.ts";
import type { ContentsEntry, Package, Page } from "./package.ts";

/**
 * Elements whose inside is not text of the Book. Together with the parser, this decides the fingerprint
 * in `docs/spec/book-text.md`, so it can never change.
 */
const SKIPPED = new Set("head script style template svg img audio video object iframe nav rt rp annotation annotation-xml".split(" "));
const NARRATED_TYPES = new Set("chapter part volume prologue epilogue foreword preface introduction afterword dedication epigraph".split(" "));
const LEFT_OUT_TYPES = new Set(
  "cover titlepage halftitlepage copyright-page imprint imprimatur toc loi lot index colophon endnotes footnotes rearnotes acknowledgments acknowledgements appendix glossary bibliography".split(" "),
);

/** A title page is shorter than this many words. */
const TITLE_PAGE = 200;
/**
 * Text before the first contents entry is a title or copyright page when it is shorter than this many words.
 * What is called a cover or title page and is not shorter holds more than that.
 */
const FRONT_MATTER = 500;

type Draft = SectionContent & {
  page: Page;
  entry: ContentsEntry | undefined;
  /** What the markup says about narrating it. */
  declared: boolean | undefined;
  /** What its own heading says about narrating it, when the contents do not mention it. */
  named: boolean | undefined;
  /** Never joined to the section before it. */
  apart: boolean;
  /** Set for a list that the contents do not mention: a heading of this rank or higher ends it. */
  endsAtRank: number | undefined;
  startsWithHeading: boolean;
  links: { count: number; text: string };
  /** The contents list something, but only after this. */
  beforeContents: boolean;
  /** What would be read aloud, and what is in links. */
  words: number;
  linkWords: number;
};

function declaredBy(element: Element): boolean | undefined {
  if (isGutenbergNotice(element)) return false;
  const types = typesOf(element);
  if (types.some((type) => LEFT_OUT_TYPES.has(type))) return false;
  return types.some((type) => NARRATED_TYPES.has(type)) || undefined;
}

const isGutenbergNotice = (element: Element): boolean => /^pg-(header|footer)$/.test(element.attribs.id ?? "");

/** What a section's title, and the ones it is listed under, say about narrating it. */
function narrateByTitle(title: string, entry: ContentsEntry | undefined): boolean | undefined {
  const named = narrateByName(title);
  if (named !== undefined) return named;
  for (let parent = entry?.parent; parent; parent = parent.parent) if (leavesOutNested(parent.title)) return false;
  return undefined;
}

/** Whether a contents entry looks like a chapter, and not like a cover, a title page or something else that is left out. */
const isNarrated = (entry: ContentsEntry, book: Package): boolean => narrateByTitle(entry.title, entry) ?? !namesBook(entry.title, book);

const rankOf = (element: Element): number | undefined => Number(/^h([1-6])$/.exec(nameOf(element))?.[1]) || undefined;

/** Splits the pages into sections: at every contents entry, and where the contents forgot one. */
export function splitSections(book: Package): SectionContent[] {
  return joinDrafts(draftSections(book), book).map(({ title, narrate, blocks, between, unread }) => ({ title, narrate, blocks, between, unread }));
}

/** A `figure`, with the last thing shown in it, which takes its caption. */
type Figure = { last?: Illustration; caption: Run[] };

/** What the walk knows from the elements that hold the one it is at. */
type Inherited = {
  silent: boolean;
  declared: boolean | undefined;
  link: boolean;
  script: Run["script"];
  figure: Figure | undefined;
  /** What is around it and is shown as one thing. */
  within: "table" | "caption" | "math" | undefined;
  /** In a footnote or in what calls it, which are not shown. */
  hidden: boolean;
};

function draftSections(book: Package): Draft[] {
  const pageEntries = new Map<string, ContentsEntry>();
  const entries = new Map<Element, ContentsEntry>();
  /** When several entries point to the same place, the first one that is narrated wins. */
  const keep = <Place>(kept: Map<Place, ContentsEntry>, place: Place, entry: ContentsEntry) => {
    const other = kept.get(place);
    if (!other || (!isNarrated(other, book) && isNarrated(entry, book))) kept.set(place, entry);
  };
  for (const entry of book.contents) {
    const page = book.pages.find(({ path }) => path === entry.page);
    const element = page?.ids.get(entry.id);
    if (!element || holds(element, page!.body)) {
      keep(pageEntries, entry.page, entry);
      continue;
    }
    const block = blockOf(element);
    const start = block && !holdsBlocks(block) ? block : element;
    keep(entries, start, entry);
  }

  const notes = findNotes(book);
  const called = new Set(notes.marks.values());
  const counted = new Set<Element>();
  const isLeftOut = (element: Element): boolean => SKIPPED.has(nameOf(element)) || isPageNumber(element) || notes.marks.has(element) || notes.bodies.has(element);
  const drafts: Draft[] = [];
  let runs: Run[] = [];
  /** What is shown among the runs. Where it goes, and which images are formulas, is known once their block is complete. */
  let waiting = new Map<Picture | Formula, { /** Of an image. */ element?: Element; figure: Figure | undefined }>();
  let heading = false;

  const current = (): Draft => drafts.at(-1)!;
  /** Whether text that goes on from here would be left out, as far as can be told before the sections are complete. */
  const isLeavingOut = (): boolean => {
    const said = current().declared ?? current().named;
    if (said !== undefined) return !said;
    if (narrateByName(firstLine(current())) === false) return true;
    if (!drafts.some(({ entry }) => entry)) return book.contents.length > 0;
    const owner = drafts.findLast(({ entry, apart }) => entry || apart)!;
    return owner.entry ? !isNarrated(owner.entry, book) : (owner.declared ?? owner.named) === false;
  };
  const show = (shown: Illustration) => current().between.push({ before: current().blocks.length, shown });
  const flush = () => {
    const after: Illustration[] = [];
    if (waiting.size) {
      const isRead = ({ text, silent }: Run) => !silent && cleanText(text) !== "";
      const hasText = runs.some(isRead);
      let begun = false;
      runs = runs.filter((run) => {
        const { shown } = run;
        begun ||= isRead(run);
        if (!shown) return true;
        const { element, figure } = waiting.get(shown)!;
        if (shown.type === "image" && element) {
          shown.formula = isFormulaImage(element, figure ? "figure" : hasText ? "text" : "alone");
          current().unread[shown.formula ? "formulas" : "images"]++;
        }
        // Only what shares its block with text stays in it, and an image of a figure not even then.
        if (hasText && !(figure && shown.type === "image")) return true;
        if (figure) figure.last = shown;
        if (begun) after.push(shown);
        else show(shown);
        return false;
      });
      waiting = new Map();
    }
    // What is only shown never makes a block, or it would change where sections start.
    if (runs.some((run) => run.text.trim())) {
      if (!current().blocks.length) current().startsWithHeading = heading;
      current().blocks.push(runs);
    }
    after.forEach(show);
    runs = [];
  };
  const open = (page: Page, start: Partial<Draft>) => {
    flush();
    const last = drafts.at(-1);
    if (last && last.page === page && !last.entry && !last.blocks.length) {
      Object.assign(last, start, { declared: start.declared ?? last.declared });
      return;
    }
    drafts.push({
      page,
      title: "",
      narrate: true,
      blocks: [],
      between: [],
      unread: { footnotes: 0, images: 0, tables: 0, formulas: 0 },
      entry: undefined,
      declared: undefined,
      named: undefined,
      apart: false,
      endsAtRank: undefined,
      startsWithHeading: false,
      links: { count: 0, text: "" },
      beforeContents: false,
      words: 0,
      linkWords: 0,
      ...start,
    });
  };

  for (const page of book.pages) {
    const walk = (node: ChildNode, inherited: Inherited) => {
      if (isText(node)) {
        runs.push({ text: node.data, silent: inherited.silent, ...(inherited.script && { script: inherited.script }) });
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
      const declared = declaredBy(node) ?? inherited.declared;
      if (block) flush();

      const entry = entries.get(node);
      const gutenberg = isGutenbergNotice(node);
      if (entry) open(page, { entry, declared });
      else if (gutenberg) open(page, { title: `Project Gutenberg ${node.attribs.id!.slice(3)}`, declared, apart: true });
      else if (block && (!current().entry || current().blocks.length)) {
        const named = narrateUnlisted(node, rank, isLeavingOut);
        if (named !== undefined) open(page, { declared, named, apart: true, endsAtRank: named ? undefined : (rank ?? 6) });
        else if (rank && current().blocks.length && rank <= (current().endsAtRank ?? 0)) open(page, { declared, apart: true });
      }

      const unread = current().unread;
      const dataTable = name === "table" && isDataTable(node);
      if (dataTable && !inherited.silent) unread.tables++;
      if (name === "math") unread.formulas++;
      else if ((name === "img" || name === "svg") && node.attribs.role !== "presentation") {
        const picture = pictureOf(node, page.path);
        if (inherited.hidden) unread[isFormulaImage(node, "alone") ? "formulas" : "images"]++;
        else if (inherited.within) {
          unread.images++;
          if (inherited.within !== "math") show(picture);
        } else {
          waiting.set(picture, { element: node, figure: inherited.figure });
          runs.push({ text: "", silent: false, shown: picture });
        }
      }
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
      const hidden = inherited.hidden || isNote || note !== undefined;
      const figure: Inherited["figure"] = name === "figure" ? { caption: [] } : inherited.figure;
      let within = inherited.within;
      if (!hidden && within) {
        // What could be written is in the text of the cell or of the caption.
        if (name === "math" && within !== "math" && !mathRuns(node).length) show(formulaOf(node, page.path));
      } else if (!hidden && dataTable) {
        const table = tableOf(node, isLeftOut);
        show(table);
        if (figure) figure.last = table;
        within = "table";
      } else if (!hidden && name === "figcaption" && figure) {
        for (const run of shownText(node, isLeftOut)) figure.caption.push(run);
        figure.caption.push({ text: " ", silent: false });
        within = "caption";
      } else if (!hidden && name === "math") {
        const shown = formulaOf(node, page.path);
        waiting.set(shown, { figure });
        runs.push({ text: "", silent: false, shown });
      }
      const link = name === "a" && Boolean(node.attribs.href) && !hasScheme(node.attribs.href!);
      if (link) {
        current().links.count++;
        // Links often have nothing between them, and would count as one word.
        current().links.text += " ";
      }
      if (name === "math") within = "math";
      if (rank) heading = true;
      for (const child of node.children) walk(child, { silent, declared, link: inherited.link || link, script: inherited.script ?? scriptOf(node), figure, within, hidden });
      if (block) flush();
      if (name === "figure" && figure) {
        const { last } = figure;
        const caption = lineOf(figure.caption);
        if (last) {
          if (caption) last.caption = last.caption ? joinLines(last.caption, caption) : caption;
          if (inherited.figure) inherited.figure.last = last;
        } else if (caption) show({ type: "caption", caption });
      }
      if (rank) heading = false;
      if (gutenberg) open(page, { apart: true });
    };

    open(page, { entry: pageEntries.get(page.path), declared: leadingDeclaration(page) });
    const declared = isTag(page.body) ? declaredBy(page.body) : undefined;
    for (const child of page.body.children) walk(child, { silent: false, declared, link: false, script: undefined, figure: undefined, within: undefined, hidden: false });
    flush();
  }
  return drafts;
}

/** Text that belongs to the Book but makes no sense read aloud. */
const isSilent = (element: Element): boolean =>
  ["math", "figcaption"].includes(nameOf(element)) || isPageNumber(element);

/** Where a page of the printed edition starts. */
const isPageNumber = (element: Element): boolean => typesOf(element).includes("pagebreak") || /(^|\s)pagenum(\s|$)/i.test(element.attribs.class ?? "");

/** Tables are also used to place text on the page: those have one column, or hold headings. */
function isDataTable(table: Element): boolean {
  if (table.attribs.role === "presentation") return false;
  return rowsOf(table).some((row) => childElements(row).filter(holdsText).length > 1) && !elements(table).some(rankOf);
}

/** What the outermost markup of a page says, looking only at what wraps its start. */
function leadingDeclaration(page: Page): boolean | undefined {
  let element = isTag(page.body) ? page.body : childElements(page.body)[0];
  while (element) {
    const declared = declaredBy(element);
    if (declared !== undefined) return declared;
    element = childElements(element)[0];
  }
  return undefined;
}

/**
 * Whether to narrate the preface, contents page or the like that starts here without being in the contents.
 * Undefined when none does.
 */
function narrateUnlisted(element: Element, rank: number | undefined, isLeavingOut: () => boolean): boolean | undefined {
  if (holdsBlocks(element)) return undefined;
  const text = textOf(element);
  if (text.length > 80) return undefined;
  if (rank && rank <= 2) return narrateByName(text);
  // Inside a chapter, a smaller heading such as "Introduction" is only a piece of it.
  if (rank && narrateByName(text) && isLeavingOut()) return true;
  return /^((table of )?contents|transcribers? notes?)$/.test(plain(text)) ? false : undefined;
}

const spokenText = (draft: SectionContent): string => draft.blocks.map(readableText).join("\n");
const firstLine = (draft: Draft): string => (draft.blocks[0] ? readableText(draft.blocks[0].map((run) => ({ ...run, silent: false }))) : "");

function joinDrafts(drafts: Draft[], book: Package): Draft[] {
  const sections: Draft[] = [];
  let listed = false;
  for (const draft of drafts) {
    const { entry, page, blocks, between, unread } = draft;
    const previous = sections.at(-1);
    if (entry) listed = true;
    else if (!blocks.length && UNREAD_KINDS.every((kind) => !unread[kind])) continue;
    draft.words = countWords(spokenText(draft));
    draft.linkWords = countWords(draft.links.text);
    draft.beforeContents = !listed && book.contents.length > 0;

    const joins =
      previous &&
      listed &&
      !entry &&
      !draft.apart &&
      !page.auxiliary &&
      !previous.page.auxiliary &&
      (draft.declared ?? narrateByName(firstLine(draft))) === undefined &&
      ((previous.narrate && !isOpening(previous.title)) || !draft.startsWithHeading);
    if (joins) {
      for (const { before, shown } of between) previous.between.push({ before: previous.blocks.length + before, shown });
      for (const block of blocks) previous.blocks.push(block);
      for (const kind of UNREAD_KINDS) previous.unread[kind] += unread[kind];
      previous.links.count += draft.links.count;
      previous.words += draft.words;
      previous.linkWords += draft.linkWords;
      // What is proposed depends on how much text it has, and it has more now.
      previous.narrate = propose(previous, book);
      continue;
    }
    draft.title ||= entry?.title || shorten(firstLine(draft)) || (sections.length ? "Images" : "Cover");
    draft.narrate = propose(draft, book);
    sections.push(draft);
  }
  return sections;
}

function propose({ page, declared, named, title, entry, links, words, linkWords, beforeContents }: Draft, book: Package): boolean {
  if (page.auxiliary) return false;
  if (declared !== undefined) return declared;
  const said = named ?? narrateByTitle(title, entry);
  if (said === false && !(isOpening(title) && words >= FRONT_MATTER)) return false;
  // Before believing a title such as "Preface": a contents page can start with the name of what it lists first.
  if (links.count >= 10 && linkWords * 2 > words) return false;
  if (said) return true;
  if (words < TITLE_PAGE && namesBook(title, book)) return false;
  return !(beforeContents && words < FRONT_MATTER);
}

function namesBook(sectionTitle: string, book: Package): boolean {
  const [section, title, author] = [plain(sectionTitle), plain(book.title), plain(book.author)];
  const has = (text: string, part: string) => part.length >= 4 && ` ${text} `.includes(` ${part} `);
  return has(section, title) || has(section, author) || (section.length >= 4 && `${title} `.startsWith(`${section} `));
}

function shorten(text: string): string {
  const letters = visibleCharacters(text, 51);
  return letters.length > 50 ? `${letters.slice(0, 49).join("").trimEnd()}…` : text;
}
