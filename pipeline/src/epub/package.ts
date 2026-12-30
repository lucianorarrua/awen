import { posix } from "node:path";
import type { Document, Element, ParentNode } from "domhandler";
import { parseDocument } from "htmlparser2";
import { UnreadableBook } from "../ports.ts";
import type { Archive } from "./archive.ts";
import { childElements, cleanText, elements, findAll, nameOf, textOf, typesOf } from "./markup.ts";

/** A place inside the EPUB. An empty `id` is the start of the page. */
export type Target = { page: string; id: string };
export type ContentsEntry = Target & { title: string; parent: ContentsEntry | undefined };
export type Page = {
  path: string;
  body: ParentNode;
  ids: Map<string, Element>;
  /** The file marks it as outside the reading order. */
  auxiliary: boolean;
};
export type Package = { title: string; author: string; language: string; pages: Page[]; contents: ContentsEntry[] };

const parseXml = (text: string): Document => parseDocument(text, { xmlMode: true });
/** HTML rules, because many books are not well-formed XML and still open everywhere. */
const parsePage = (text: string): Document => parseDocument(text, { recognizeSelfClosing: true, recognizeCDATA: true });

export function resolve(from: string, href: string): Target {
  const [path = "", id = ""] = href.split("#");
  return { page: path ? posix.join(posix.dirname(from), unescape(path)) : from, id: unescape(id) };
}

function unescape(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export async function readPackage(archive: Archive): Promise<Package> {
  const need = async (path: string): Promise<string> => {
    const text = await archive.read(path);
    if (text === undefined) throw new UnreadableBook("damaged", `${path} is missing`);
    return text;
  };

  const root = findAll(parseXml(await need("META-INF/container.xml")), "rootfile")[0]?.attribs["full-path"];
  if (!root) throw new UnreadableBook("damaged", "it does not say where the book starts");
  const opf = parseXml(await need(root));
  const spine = findAll(opf, "spine")[0];
  if (!spine) throw new UnreadableBook("damaged", "it has no reading order");
  const items = new Map(findAll(opf, "item").map((item) => [item.attribs.id, item.attribs]));

  const pages = new Map<string, Page>();
  for (const { attribs } of findAll(spine, "itemref")) {
    const item = items.get(attribs.idref);
    if (!item?.href) throw new UnreadableBook("damaged", "its reading order names a page that is missing");
    const path = resolve(root, item.href).page;
    if (pages.has(path)) continue;
    const document = parsePage(item["media-type"]?.startsWith("image/") ? "<img/>" : await need(path));
    const ids = new Map<string, Element>();
    for (const element of elements(document)) {
      for (const id of [element.attribs.id, element.attribs.name]) if (id && !ids.has(id)) ids.set(id, element);
    }
    pages.set(path, { path, body: findAll(document, "body")[0] ?? document, ids, auxiliary: attribs.linear === "no" });
  }

  const contents: ContentsEntry[] = [];
  const add = (from: string, href: string | undefined, title: string, parent: ContentsEntry | undefined) => {
    if (!href) return parent;
    const target = resolve(from, href);
    const page = pages.get(target.page);
    if (!page) return parent;
    const entry = { ...target, id: page.ids.has(target.id) ? target.id : "", title: cleanText(title), parent };
    contents.push(entry);
    return entry;
  };

  const all = [...items.values()];
  const nav = all.find((item) => item.properties?.split(/\s+/).includes("nav"))?.href;
  if (nav) {
    const path = resolve(root, nav).page;
    const list = findAll(parsePage((await archive.read(path)) ?? ""), "nav").find((element) => typesOf(element).includes("toc"));
    const walk = (node: ParentNode, parent: ContentsEntry | undefined) => {
      let current = parent;
      for (const child of childElements(node)) {
        if (nameOf(child) === "a") current = add(path, child.attribs.href, textOf(child), parent);
        else walk(child, current);
      }
    };
    if (list) walk(list, undefined);
  }
  const ncx = items.get(spine.attribs.toc) ?? all.find((item) => item["media-type"] === "application/x-dtbncx+xml");
  if (!contents.length && ncx?.href) {
    const path = resolve(root, ncx.href).page;
    const walk = (node: ParentNode, parent: ContentsEntry | undefined) => {
      for (const point of childElements(node).filter((child) => nameOf(child) === "navpoint")) {
        const label = findAll(point, "text")[0];
        const source = childElements(point).find((child) => nameOf(child) === "content")?.attribs.src;
        walk(point, add(path, source, label ? textOf(label) : "", parent));
      }
    };
    const map = findAll(parseXml((await archive.read(path)) ?? ""), "navmap")[0];
    if (map) walk(map, undefined);
  }

  const metadata = (name: string): string => {
    const element = findAll(opf, name)[0];
    return element ? textOf(element) : "";
  };
  return { title: metadata("title") || "Untitled", author: metadata("creator"), language: metadata("language"), pages: [...pages.values()], contents };
}
