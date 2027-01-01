import { type Element } from "domhandler";
import { blockOf, childElements, cleanText, elements, findAll, hasScheme, holdsBlocks, isBlock, nameOf, textNodes, textOf, typesOf } from "./markup.ts";
import { resolve, type Package, type Page } from "./package.ts";

export type Notes = {
  /** The link that calls each note, and the element that holds the note, or its target when that is unclear. */
  marks: Map<Element, Element>;
  bodies: Set<Element>;
};

const MARK = /^[[(]?(\d+[a-z]?|[*†‡§]+)[\])]?$/;
const NOTE_TYPES = /^(foot|end|rear)notes?$/;
const NOTE_CLASS = /(^|\s)(foot|end)notes?(\s|$)/i;
const HOLDS_NOTE = new Set("p li aside div dd dt td tr section blockquote".split(" "));

/** Finds notes by what the file says, or by a number and a block that link to each other. */
export function findNotes({ pages, contents }: Package): Notes {
  const notes: Notes = { marks: new Map(), bodies: new Set() };
  const order = new Map<Element, number>();
  for (const page of pages) for (const element of elements(page.body)) order.set(element, order.size);

  const listed = new Set(contents.map((entry) => pages.find((page) => page.path === entry.page)?.ids.get(entry.id)));
  /** A numbered chapter and its line in a contents page link to each other just like a note does. */
  const isChapter = (element: Element) => [element, ...elements(element)].some((inner) => listed.has(inner) || /^h[1-6]$/.test(nameOf(inner)));

  const follow = (page: Page, link: Element): { page: Page; element: Element } | undefined => {
    const href = link.attribs.href;
    if (nameOf(link) !== "a" || !href || hasScheme(href)) return undefined;
    const target = resolve(page.path, href);
    const found = pages.find((candidate) => candidate.path === target.page);
    const element = found?.ids.get(target.id);
    return found && element && { page: found, element };
  };

  /** The links inside a note, each with the block it goes to. Many links can share one note, so it is worked out once. */
  const linksIn = remember((body: Element, page: Page) =>
    [body, ...elements(body)].flatMap((link) => {
      const target = follow(page, link);
      return target ? [{ link, block: blockOf(target.element) }] : [];
    }),
  );
  // Apart, because the number is often in an element of its own with no space after it.
  const startOf = remember((block: Element) => cleanText(textNodes(block).join(" ")).replace(/^[\s[(]+/, "").slice(0, 50));

  for (const page of pages) {
    for (const element of elements(page.body)) {
      if (isDeclaredNote(element) || (isBlock(element) && NOTE_CLASS.test(element.attribs.class ?? ""))) {
        notes.bodies.add(element);
      }
      const target = follow(page, element);
      if (!target) continue;
      const body = noteAt(target.element);
      const goesBack = order.get(target.element)! < order.get(element)!;
      const isNoteref = typesOf(element).includes("noteref");
      if (!isNoteref && (!body || !MARK.test(textOf(element)))) continue;
      const calling = blockOf(element);
      const back = body ? linksIn(body, target.page).flatMap(({ link, block }) => (block === calling ? [link] : [])) : [];
      const marks = [element, ...back].map(markOf).filter((mark) => mark !== undefined);
      const callingIsNumbered = calling !== undefined && startsWithAny(startOf(calling), marks);
      const bodyIsNumbered = body !== undefined && startsWithAny(startOf(body), marks);
      const looksLikeNote = back.length > 0 && bodyIsNumbered && !callingIsNumbered;
      if (isNoteref) {
        const declared = body !== undefined && isDeclaredNote(body);
        const isReturn = goesBack ? !looksLikeNote : back.some((link) => typesOf(link).includes("noteref")) && callingIsNumbered && !bodyIsNumbered;
        if (isReturn && !declared) continue;
        notes.marks.set(element, body ?? target.element);
        if (body) notes.bodies.add(body);
        continue;
      }
      if (!body || !back.length || isChapter(body)) continue;
      // A number that something like "back" answers calls a note. Between two numbers, the note is the block
      // that starts with one, and when that does not tell them apart both are read.
      if (!looksLikeNote && (goesBack || back.some(markOf))) continue;
      if (goesBack && calling && isChapter(calling)) continue;
      notes.marks.set(element, body);
      notes.bodies.add(body);
    }
  }
  return notes;
}

/** The number or sign that a link shows, without its brackets. */
const markOf = (link: Element): string | undefined => MARK.exec(textOf(link))?.[1];

/** Whether a text starts with one of these marks, and not with a longer number or word. */
const startsWithAny = (text: string, marks: string[]): boolean =>
  marks.some((mark) => text.startsWith(mark) && !/^([\p{L}\p{N}*†‡§]|[.,]\d)/u.test(text.slice(mark.length)));

/** The same function, working out each element only once. */
function remember<Rest extends unknown[], Result>(work: (element: Element, ...rest: Rest) => Result): (element: Element, ...rest: Rest) => Result {
  const known = new Map<Element, Result>();
  return (element, ...rest) => {
    if (!known.has(element)) known.set(element, work(element, ...rest));
    return known.get(element)!;
  };
}

const isDeclaredNote = (element: Element): boolean => typesOf(element).some((type) => NOTE_TYPES.test(type));

/** The block that holds the note a link points at. The target is often an empty anchor just before it. */
function noteAt(target: Element): Element | undefined {
  let block = blockOf(target);
  if (block && block !== target && nameOf(block) !== "li" && holdsBlocks(block)) {
    let anchor = target;
    while (anchor.parent !== block) anchor = anchor.parent as Element;
    block = nextElement(anchor);
  }
  if (block && !textOf(block)) block = nextElement(block);
  return block && HOLDS_NOTE.has(nameOf(block)) ? block : undefined;
}

function nextElement(element: Element): Element | undefined {
  const siblings = element.parent ? childElements(element.parent) : [];
  return siblings[siblings.indexOf(element) + 1];
}

/** Whether an element is one note, rather than a list of them. */
export const isSingleNote = (element: Element, { bodies }: Notes): boolean =>
  ![...elements(element)].some((inner) => bodies.has(inner)) && !findAll(element, "li").length;
