import { posix } from "node:path";
import type { ChildNode, Document, Element, ParentNode } from "domhandler";
import { DomHandler, Parser, type ParserOptions } from "htmlparser2";
import { UnreadableBook, UnusableImage, type Image } from "../ports.ts";
import type { Archive } from "./archive.ts";
import { childElements, cleanText, elements, findAll, nameOf, textOf, typesOf, wrappedIn } from "./markup.ts";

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
export type Package = {
  title: string;
  /** The first one named, whatever they did. */
  author: string;
  /** Without those who did something else, such as the illustrator. */
  authors: string[];
  language: string;
  pages: Page[];
  contents: ContentsEntry[];
  cover(): Promise<Image | undefined>;
  /** Rejects with `UnusableImage` when there is none at that path that can be shown. */
  image(path: string): Promise<Image>;
};

/** Far above any real book, and low enough for what walks the tree to finish. */
const DEEPEST = 1_000;
const MOST_NODES = 5_000_000;

const XML: ParserOptions = { xmlMode: true };
/**
 * HTML rules, because many books are not well-formed XML and still open everywhere.
 * What the parser makes of a page decides the fingerprint, so another version of `htmlparser2` can turn
 * every Book into another one: upgrade it only if the shared cases in `docs/spec/cases/book-text.json` still pass.
 */
const HTML: ParserOptions = { recognizeSelfClosing: true, recognizeCDATA: true };

/** Parses the files of one book, and refuses a book too big or too nested to work with. */
function bookParser(): (path: string, text: string, options: ParserOptions) => Document {
  let nodes = 0;
  return (path, text, options) => {
    class Handler extends DomHandler {
      protected override addNode(node: ChildNode): void {
        if (++nodes > MOST_NODES) throw new UnreadableBook("damaged", "it has too many tags");
        if (this.tagStack.length > DEEPEST) throw new UnreadableBook("damaged", `${path} has too many tags inside each other`);
        super.addNode(node);
      }
    }
    const handler = new Handler(undefined, options);
    new Parser(handler, options).end(text);
    return handler.root;
  };
}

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

  const parse = bookParser();
  const root = findAll(parse("META-INF/container.xml", await need("META-INF/container.xml"), XML), "rootfile")[0]?.attribs["full-path"];
  if (!root) throw new UnreadableBook("damaged", "it does not say where the book starts");
  const opf = parse(root, await need(root), XML);
  const spine = findAll(opf, "spine")[0];
  if (!spine) throw new UnreadableBook("damaged", "it has no reading order");
  const items = new Map(findAll(opf, "item").map((item) => [item.attribs.id, item.attribs]));

  const pages = new Map<string, Page>();
  for (const { attribs } of findAll(spine, "itemref")) {
    const item = items.get(attribs.idref);
    if (!item?.href) throw new UnreadableBook("damaged", "its reading order names a page that is missing");
    const path = resolve(root, item.href).page;
    if (pages.has(path)) continue;
    const document = parse(path, item["media-type"]?.startsWith("image/") ? `<img src="${encodeURIComponent(posix.basename(path))}"/>` : await need(path), HTML);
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
    const list = findAll(parse(path, (await archive.read(path)) ?? "", HTML), "nav").find((element) => typesOf(element).includes("toc"));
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
    const map = findAll(parse(path, (await archive.read(path)) ?? "", XML), "navmap")[0];
    // The first text inside each element, and what it says. Points can be deep inside each other, so none looks for its own.
    const labels = new Map<ParentNode, Element>();
    for (const text of map ? findAll(map, "text") : []) {
      for (let node = text.parent; node && !labels.has(node); node = node.parent) labels.set(node, text);
    }
    const titles = new Map<Element, string>();
    const titleOf = (point: Element): string => {
      const label = labels.get(point);
      if (!label) return "";
      const title = titles.get(label) ?? textOf(label);
      titles.set(label, title);
      return title;
    };
    const walk = (node: ParentNode, parent: ContentsEntry | undefined) => {
      for (const point of childElements(node).filter((child) => nameOf(child) === "navpoint")) {
        const source = childElements(point).find((child) => nameOf(child) === "content")?.attribs.src;
        walk(point, add(path, source, titleOf(point), parent));
      }
    };
    if (map) walk(map, undefined);
  }

  const metadata = (name: string): string => {
    const element = findAll(opf, name)[0];
    return element ? textOf(element) : "";
  };
  const metas = findAll(opf, "meta");
  const isRole = (element: Element): boolean => nameOf(element) === "meta" && element.attribs.property === "role";
  for (const outer of elements(opf)) {
    if (nameOf(outer) !== "creator" && !isRole(outer)) continue;
    // Stopping at the first one keeps this to a single pass: until then, none is inside another.
    for (const inner of elements(outer)) {
      if (nameOf(inner) === "creator" || isRole(inner)) throw new UnreadableBook("damaged", "it has authors or roles inside each other");
    }
  }
  /** What the file says apart that each id did. */
  const refined = new Map<string, Set<string>>();
  for (const meta of metas) {
    const { refines } = meta.attribs;
    if (!refines?.startsWith("#") || !isRole(meta)) continue;
    const role = textOf(meta).toLowerCase();
    if (!role) continue;
    const id = refines.slice(1);
    refined.set(id, (refined.get(id) ?? new Set()).add(role));
  }
  const isAuthor = ({ attribs }: Element): boolean => {
    const role = (attribs["opf:role"] ?? "").trim().toLowerCase();
    const others = attribs.id ? refined.get(attribs.id) : undefined;
    return (!role && !others) || role === "aut" || Boolean(others?.has("aut"));
  };
  const authors = findAll(opf, "creator").filter(isAuthor).map(textOf).filter(Boolean);

  const coverName = metas.find(({ attribs }) => attribs.name === "cover")?.attribs.content;
  const cover = all.find((item) => item.properties?.split(/\s+/).includes("cover-image")) ?? (coverName ? (items.get(coverName) ?? all.find(({ href }) => href === coverName)) : undefined);
  const image = async (path: string): Promise<Image> => {
    const found = await archive.readImage(path).catch((error: unknown) => {
      if (error instanceof UnusableImage && /\.svgz?$/i.test(path)) return undefined;
      throw error;
    });
    if (found) return found;
    // Not worth refusing the book for, as the same would be in one of its pages.
    const svg = await archive.read(path).then((text) => text && findAll(parse(path, text, XML), "svg")[0]).catch(() => undefined);
    const wrapped = svg && wrappedIn(svg);
    if (!wrapped || /^[a-z][a-z\d+.-]*:/i.test(wrapped)) throw new UnusableImage(svg ? "it is an SVG drawing" : "it is missing or damaged");
    return archive.readImage(resolve(path, wrapped).page);
  };
  return {
    title: metadata("title") || "Untitled",
    author: metadata("creator"),
    authors: [...new Set(authors)],
    language: metadata("language"),
    pages: [...pages.values()],
    contents,
    cover: async () => (cover?.href ? archive.readImage(resolve(root, cover.href).page).catch(() => undefined) : undefined),
    image,
  };
}
