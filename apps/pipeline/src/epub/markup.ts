import { hasChildren, isTag, isText, type Element, type ParentNode } from "domhandler";
import { DomUtils } from "htmlparser2";
import { INVISIBLE } from "../book.ts";

const BLOCKS = new Set(
  "address article aside blockquote body caption center dd details dialog div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr legend li main menu ol p pre section summary table tbody td tfoot th thead tr ul".split(" "),
);

/** An element's name without its namespace prefix. */
export const nameOf = (element: Element): string => element.name.replace(/^.*:/, "").toLowerCase();

export const isBlock = (element: Element): boolean => BLOCKS.has(nameOf(element));

/** Every element inside a node, in the order of the page. */
export function* elements(node: ParentNode): Generator<Element> {
  const pending = childElements(node).reverse();
  for (let element = pending.pop(); element; element = pending.pop()) {
    yield element;
    for (let i = element.children.length - 1; i >= 0; i--) {
      const child = element.children[i]!;
      if (isTag(child)) pending.push(child);
    }
  }
}

export const findAll = (node: ParentNode, name: string): Element[] => [...elements(node)].filter((element) => nameOf(element) === name);

export const childElements = (node: ParentNode): Element[] => node.children.filter(isTag);

/** An element's `epub:type` and `role` words, with the `doc-` of roles removed. */
export const typesOf = ({ attribs }: Element): string[] =>
  `${attribs["epub:type"] ?? ""} ${(attribs.role ?? "").replace(/\bdoc-/g, "")}`.toLowerCase().split(/\s+/).filter(Boolean);

/** The pieces of text inside an element. */
export const textNodes = (element: Element): string[] => element.children.flatMap((child) => (isText(child) ? [child.data] : isTag(child) ? textNodes(child) : []));

export const textOf = (element: Element): string => cleanText(DomUtils.textContent(element));

export const cleanText = (text: string): string =>
  text
    .replace(new RegExp(INVISIBLE, "g"), "")
    .replace(/\s+/g, " ")
    .trim();

export const holdsBlocks = (element: Element): boolean => {
  for (const inner of elements(element)) if (isBlock(inner)) return true;
  return false;
};

/** Whether an element has text, found without reading all of it. */
export const holdsText = (node: ParentNode): boolean => node.children.some((child) => (isText(child) ? cleanText(child.data) : hasChildren(child) && holdsText(child)));

/** The nearest block that is, or holds, an element. */
export function blockOf(element: Element): Element | undefined {
  let current: ParentNode | null = element;
  while (current && hasChildren(current)) {
    if (isTag(current) && isBlock(current)) return current;
    current = current.parent;
  }
  return undefined;
}

/** Whether an element is, or contains, a node. */
export function holds(element: Element, node: ParentNode): boolean {
  for (let current: ParentNode | null = node; current; current = current.parent) if (current === element) return true;
  return false;
}
