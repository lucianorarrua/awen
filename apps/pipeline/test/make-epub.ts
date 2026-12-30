import { crc32 } from "node:zlib";

export type Files = Record<string, string | Buffer>;

/** Writes an uncompressed ZIP, enough for any reader to open. */
export function zip(files: Files): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [path, content] of Object.entries(files)) {
    const name = Buffer.from(path);
    const data = Buffer.from(content as string);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // names are UTF-8
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    local.copy(central, 6, 4, 30);
    central.writeUInt32LE(offset, 42);
    parts.push(local, name, data);
    directory.push(central, name);
    offset += 30 + name.length + data.length;
  }
  const size = directory.reduce((sum, part) => sum + part.length, 0);
  const count = Object.keys(files).length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...directory, end]);
}

export type EpubOptions = {
  /** File name to the inside of its body, in reading order. */
  pages: Record<string, string>;
  /** The inside of the contents list: `<li>` elements. None when absent. */
  contents?: string;
  /** Attributes added to a page's `itemref`, such as `linear="no"`. */
  spine?: Record<string, string>;
  /** More `<item>` elements, such as a cover. */
  manifest?: string;
  title?: string;
  author?: string;
  /** Extra or replacement files, by full path. */
  files?: Files;
};

export const page = (body: string): string =>
  `<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title/></head><body>${body}</body></html>`;

const container = `<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`;

export function epubFiles(options: EpubOptions): Files {
  const names = Object.keys(options.pages);
  const items = names.map((name, i) => `<item id="p${i}" href="${encodeURI(name)}" media-type="application/xhtml+xml"/>`);
  if (options.contents) items.push(`<item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/>`);
  const refs = names.map((name, i) => `<itemref idref="p${i}" ${options.spine?.[name] ?? ""}/>`);
  return {
    mimetype: "application/epub+zip",
    "META-INF/container.xml": container,
    "OEBPS/book.opf": `<package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${options.title ?? "Alice's Adventures in Wonderland"}</dc:title><dc:creator>${options.author ?? "Lewis Carroll"}</dc:creator><dc:language>en</dc:language></metadata><manifest>${items.join("")}${options.manifest ?? ""}</manifest><spine>${refs.join("")}</spine></package>`,
    ...(options.contents && { "OEBPS/nav.xhtml": page(`<nav epub:type="toc"><h1>Contents</h1><ol>${options.contents}</ol></nav>`) }),
    ...Object.fromEntries(names.map((name) => [`OEBPS/${name}`, page(options.pages[name]!)])),
    ...options.files,
  };
}

export const epub = (options: EpubOptions): Buffer => zip(epubFiles(options));
