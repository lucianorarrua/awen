import { hasChildren, isTag, isText, type ChildNode, type Element, type ParentNode } from "domhandler";
import { lineOf } from "../book.ts";
import type { Cell, Formula, Picture, Run, Table } from "../ports.ts";
import { formulaRuns, UnsupportedMath } from "./math.ts";
import { blockOf, childElements, cleanText, isBlock, nameOf, rowsOf, textOf, wrappedIn } from "./markup.ts";
import { resolve } from "./package.ts";

/** Where an image is: in a block with text to read, in one without, or where none is taken for a formula. */
export type Surroundings = "text" | "alone" | "figure" | "table";

const FORMULA_CLASS = /math|formula|equation|(?<![a-z])equ(?!al)/i;

const isMarkedFormula = ({ attribs }: Element): boolean => attribs.role === "math" || attribs["data-tex"] !== undefined;

/**
 * Whether an image, or an SVG drawing, is a formula. The only place that decides it: what counts formulas, shows them or
 * reads them takes its answer. See `docs/spec/book-text.md`.
 */
export function isFormulaImage(image: Element, around: Surroundings): boolean {
  if (around === "figure" || around === "table") return false;
  if (around === "text" || isMarkedFormula(image)) return true;
  const block = blockOf(image);
  // The class of a whole page says nothing about one image in it.
  return [image, block].some((element) => element && nameOf(element) !== "body" && FORMULA_CLASS.test(element.attribs.class ?? ""));
}

/** An `img` or an `svg`, whose page is at a path. What `formula` says is settled later, by `isFormulaImage`. */
export function pictureOf(element: Element, page: string): Picture {
  const svg = nameOf(element) === "svg";
  const title = svg ? childElements(element).find((child) => nameOf(child) === "title") : undefined;
  const href = svg ? wrappedIn(element) : element.attribs.src;
  return picture(page, href, element.attribs.alt ?? element.attribs["aria-label"] ?? (title && textOf(title)));
}

function picture(page: string, href: string | undefined, description = ""): Picture {
  const said = cleanText(description);
  return { type: "image", source: href?.trim() ? sourceOf(page, href.trim()) : undefined, formula: false, ...(said && { description: said }) };
}

/** What is on the web or written in the page itself is not a file of the book: its name is kept to say so. */
const sourceOf = (page: string, href: string): string => (/^[a-z][a-z\d+.-]*:/i.test(href) ? href : resolve(page, href).page);

/** A `math` element: the image that stands for it, or else a line of text. */
export function formulaOf(math: Element, page: string): Picture | Formula {
  if (math.attribs.altimg?.trim()) return { ...picture(page, math.attribs.altimg, math.attribs.alttext), formula: true };
  try {
    const line = lineOf(formulaRuns(math));
    return line ? { type: "formula", line } : { type: "formula", unsupported: "it is empty" };
  } catch (error) {
    if (error instanceof UnsupportedMath) return { type: "formula", unsupported: error.message };
    throw error;
  }
}

/** The text of something that is shown and not read aloud. `isLeftOut` tells what is not shown, with everything inside it. */
export function shownText(root: Element, isLeftOut: (element: Element) => boolean): Run[] {
  const runs: Run[] = [];
  const add = (text: string, script: Run["script"]) => runs.push({ text, silent: false, ...(script && { script }) });
  const walk = (node: ChildNode, script: Run["script"], nested: boolean) => {
    if (isText(node)) return void add(node.data, script);
    if (!hasChildren(node)) return;
    if (!isTag(node)) return node.children.forEach((child) => walk(child, script, nested));
    const name = nameOf(node);
    // A row that is not in a table of its own is a row of the table that the cell is in.
    if (isLeftOut(node) || (name === "tr" && !nested)) return;
    if (name === "math") return void runs.push(...mathRuns(node).map((run) => ({ ...run, ...(script && { script }) })));
    const apart = isBlock(node) || name === "br";
    if (apart) add(" ", undefined);
    for (const child of node.children) walk(child, script ?? scriptOf(node), nested || name === "table");
    if (apart) add(" ", undefined);
  };
  for (const child of root.children) walk(child, undefined, false);
  return runs;
}

/** What `sub` and `sup` do to their text. */
export const scriptOf = (element: Element): Run["script"] => {
  const name = nameOf(element);
  return name === "sub" || name === "sup" ? name : undefined;
};

/** A `math` element inside a text that is shown. Nothing when it cannot be written as a line. */
export function mathRuns(math: Element): Run[] {
  try {
    return formulaRuns(math);
  } catch (error) {
    if (error instanceof UnsupportedMath) return [];
    throw error;
  }
}

/** More than any real table has, and what a browser takes at most. */
const MOST_COLUMNS = 1_000;

/** A table with data, as it is shown. Its images are not in it. */
export function tableOf(element: Element, isLeftOut: (element: Element) => boolean): Table {
  const rows = rowsOf(element).map((row) => ({ cells: childElements(row).filter((cell) => ["td", "th"].includes(nameOf(cell)) && !isLeftOut(cell)).map((cell) => cellOf(cell, row, isLeftOut)) }));
  // Those that reach past the last row end there.
  rows.forEach(({ cells }, i) => {
    for (const cell of cells) {
      if (cell.rows === undefined) continue;
      cell.rows = Math.min(cell.rows || Infinity, rows.length - i);
      if (cell.rows < 2) delete cell.rows;
    }
  });
  const title = childElements(element).find((child) => nameOf(child) === "caption");
  const caption = title && lineOf(shownText(title, isLeftOut));
  return { type: "table", rows, ...(caption && { caption }) };
}

function cellOf(cell: Element, row: Element, isLeftOut: (element: Element) => boolean): Cell {
  const [columns, rows] = [cell.attribs.colspan, cell.attribs.rowspan].map((value) => (/^\s*\d+/.test(value ?? "") ? Number.parseInt(value!, 10) : 1));
  const inHead = isNamed(row.parent, "thead");
  return {
    ...(lineOf(shownText(cell, isLeftOut)) ?? { text: "" }),
    ...((nameOf(cell) === "th" || inHead) && { header: true as const }),
    ...(columns! > 1 && { columns: Math.min(columns!, MOST_COLUMNS) }),
    // None means all that are left.
    ...(rows !== 1 && { rows: rows! }),
  };
}

const isNamed = (node: ParentNode | null, name: string): boolean => node !== null && isTag(node) && nameOf(node) === name;
