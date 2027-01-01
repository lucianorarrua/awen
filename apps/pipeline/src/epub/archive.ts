import { readFile } from "node:fs/promises";
import { crc32 } from "node:zlib";
import * as yauzl from "yauzl";
import { UnreadableBook, UnusableImage, type Image } from "../ports.ts";

/** In bytes, for one file and for all that are read. Far above any real book, and low enough to survive one made to exhaust memory. */
const LARGEST_DOCUMENT = 20_000_000;
const LARGEST_TEXT = 50_000_000;

export type Archive = {
  /** The decoded text of a file inside, or undefined when there is none at that path. */
  read(path: string): Promise<string | undefined>;
  /** An image inside. Rejects with `UnusableImage` when it is missing, damaged, too large or in a format that is not supported. */
  readImage(path: string): Promise<Image>;
};

export async function openArchive(path: string): Promise<Archive> {
  const data = await readFile(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") throw new UnreadableBook("missing");
    throw error.code === "EISDIR" ? new UnreadableBook("folder") : error;
  });
  if (!data.length) throw new UnreadableBook("damaged", "it is empty");
  if (data.toString("latin1", 0, 2) !== "PK") throw new UnreadableBook("not-epub", data.toString("latin1", 0, 4) === "%PDF" ? "It looks like a PDF." : "");

  const end = endOfZip(data);
  if (end === undefined) throw new UnreadableBook("damaged", "it is incomplete");

  const entries = new Map<string, yauzl.Entry>();
  let zip: yauzl.ZipFile;
  try {
    zip = await yauzl.fromBufferPromise(data.subarray(0, end), { lazyEntries: true });
    for await (const entry of zip.eachEntry()) entries.set(entry.fileName, entry);
  } catch {
    throw new UnreadableBook("damaged", "its list of contents is not valid");
  }

  const bytesOf = async (entry: yauzl.Entry): Promise<Buffer> => {
    const chunks: Buffer[] = [];
    try {
      for await (const chunk of await zip.openReadStreamPromise(entry)) chunks.push(chunk as Buffer);
    } catch {
      throw new UnreadableBook("damaged", `${entry.fileName} is corrupt`);
    }
    const content = Buffer.concat(chunks);
    if (crc32(content) !== entry.crc32) throw new UnreadableBook("damaged", `${entry.fileName} is corrupt`);
    return content;
  };

  const sizes = new Map<string, number>();
  const archive: Archive = {
    async read(name) {
      const entry = entries.get(name);
      if (!entry) return undefined;
      if (entry.isEncrypted()) throw new UnreadableBook("protected", "a password");
      if (entry.uncompressedSize > LARGEST_DOCUMENT) throw new UnreadableBook("damaged", `${name} is too large`);
      sizes.set(name, entry.uncompressedSize);
      if (sizes.values().reduce((sum, size) => sum + size, 0) > LARGEST_TEXT) throw new UnreadableBook("damaged", "it has too much text");
      return decode(await bytesOf(entry));
    },
    async readImage(name) {
      const entry = entries.get(name);
      if (!entry) throw new UnusableImage("it is not in the file");
      if (entry.isEncrypted()) throw new UnusableImage("it has a password");
      if (entry.uncompressedSize > LARGEST_DOCUMENT) throw new UnusableImage(`it is over ${LARGEST_DOCUMENT / 1e6} MB`);
      const data = await bytesOf(entry).catch(() => {
        throw new UnusableImage("it is damaged");
      });
      const type = imageTypeOf(data);
      if (!type) throw new UnusableImage("it is not a JPEG, PNG, GIF or WebP");
      return { data, type };
    },
  };
  if (!entries.has("META-INF/container.xml")) throw new UnreadableBook("not-epub");
  await refuseProtected(archive);
  return archive;
}

/** What an image is, whatever its name says. */
function imageTypeOf(data: Buffer): Image["type"] | undefined {
  const start = data.toString("latin1", 0, 12);
  if (start.startsWith("\xFF\xD8\xFF")) return "jpg";
  if (start.startsWith("\x89PNG\r\n\x1A\n")) return "png";
  if (/^GIF8[79]a/.test(start)) return "gif";
  return /^RIFF[^]{4}WEBP$/.test(start) ? "webp" : undefined;
}

/** Where the ZIP ends. Some downloads carry a few bytes more, which is no damage. */
function endOfZip(data: Buffer): number | undefined {
  const record = data.lastIndexOf("PK\x05\x06", undefined, "latin1");
  if (record < 0 || record + 22 > data.length) return undefined;
  const end = record + 22 + data.readUInt16LE(record + 20);
  return end <= data.length ? end : undefined;
}

/** Hidden fonts are not copy protection: the text is still in the clear. */
const FONT_ALGORITHMS = new Set(["http://www.idpf.org/2008/embedding", "http://ns.adobe.com/pdf/enc#RC"]);

async function refuseProtected(archive: Archive): Promise<void> {
  const has = async (path: string, mark: string) => (await archive.read(path))?.includes(mark);
  if (await has("META-INF/license.lcpl", "")) throw new UnreadableBook("protected", "Readium LCP");
  if (await has("META-INF/sinf.xml", "fairplay")) throw new UnreadableBook("protected", "Apple FairPlay");
  if (await has("rights.xml", "kdrm")) throw new UnreadableBook("protected", "Kobo");
  const encryption = (await archive.read("META-INF/encryption.xml")) ?? "";
  const algorithms = [...encryption.matchAll(/EncryptionMethod[^>]*\bAlgorithm\s*=\s*["']([^"']+)/g)].map((match) => match[1]!);
  if (algorithms.every((algorithm) => FONT_ALGORITHMS.has(algorithm))) return;
  throw new UnreadableBook("protected", (await has("META-INF/rights.xml", "ns.adobe.com/adept")) ? "Adobe DRM" : "");
}

const MARKS = [
  ["\xEF\xBB\xBF", "utf-8"],
  ["\xFF\xFE", "utf-16le"],
  ["\xFE\xFF", "utf-16be"],
] as const;

/**
 * Valid UTF-8 wins over a `<meta>`, which tools often leave behind when they convert a page.
 * Part of the fingerprint's rules in `docs/spec/book-text.md`, like the names `TextDecoder` knows, so it can never change.
 */
function decode(content: Buffer): string {
  const start = content.subarray(0, 1024).toString("latin1");
  const mark = MARKS.find(([bytes]) => start.startsWith(bytes))?.[1];
  const declared = /^\s*<\?xml[^>]*\bencoding\s*=\s*["']([^"']+)/.exec(start)?.[1];
  const meta = /<meta[^>]*\bcharset\s*=\s*["']?([\w-]+)/i.exec(start)?.[1];
  for (const encoding of [mark, declared, "utf-8", meta]) {
    // A declaration that could be read one byte at a time is not in UTF-16, whatever it says.
    if (!encoding || (encoding !== mark && /^(utf-?16|ucs-?2|unicode)/i.test(encoding))) continue;
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(content);
    } catch {
      // Not that encoding, or not one that exists: try the next.
    }
  }
  return new TextDecoder("windows-1252").decode(content);
}
