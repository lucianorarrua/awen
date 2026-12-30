import { type Element } from "domhandler";
import { blockOf, childElements, elements, findAll, holdsBlocks, isBlock, nameOf, textOf, typesOf } from "./markup.ts";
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

/** Finds notes by what the file says, or by a number that links to a block which links back to it. */
export function findNotes({ pages, contents }: Package): Notes {
  const notes: Notes = { marks: new Map(), bodies: new Set() };
  const order = new Map<Element, number>();
  for (const page of pages) for (const element of elements(page.body)) order.set(element, order.size);

  const listed = new Set(contents.map((entry) => pages.find((page) => page.path === entry.page)?.ids.get(entry.id)));
  /** A numbered chapter and its line in a contents page link to each other just like a note does. */
  const isChapter = (element: Element) => [element, ...elements(element)].some((inner) => listed.has(inner) || /^h[1-6]$/.test(nameOf(inner)));

  const follow = (page: Page, link: Element): { page: Page; element: Element } | undefined => {
    const href = link.attribs.href;
    if (nameOf(link) !== "a" || !href || /^[a-z]+:/i.test(href)) return undefined;
    const target = resolve(page.path, href);
    const found = pages.find((candidate) => candidate.path === target.page);
    const element = found?.ids.get(target.id);
    return found && element && { page: found, element };
  };

  for (const page of pages) {
    for (const element of elements(page.body)) {
      if (isDeclaredNote(element) || (isBlock(element) && NOTE_CLASS.test(element.attribs.class ?? ""))) {
        notes.bodies.add(element);
      }
      const target = follow(page, element);
      if (!target) continue;
      const body = noteAt(target.element);
      const goesBack = order.get(target.element)! < order.get(element)!;
      if (typesOf(element).includes("noteref")) {
        if (goesBack && !(body && isDeclaredNote(body))) continue;
        notes.marks.set(element, body ?? target.element);
        if (body) notes.bodies.add(body);
        continue;
      }
      if (!body || !MARK.test(textOf(element)) || goesBack || isChapter(body)) continue;
      const calling = blockOf(element);
      const linksBack = [body, ...elements(body)].some((link) => {
        const back = follow(target.page, link);
        return back && blockOf(back.element) === calling;
      });
      if (!linksBack) continue;
      notes.marks.set(element, body);
      notes.bodies.add(body);
    }
  }
  return notes;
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
