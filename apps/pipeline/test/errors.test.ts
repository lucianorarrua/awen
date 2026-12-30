import assert from "node:assert/strict";
import { exec, execFile } from "node:child_process";
import { chmod, readdir } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { epub, epubFiles, zip, type Files } from "./make-epub.ts";
import { inspect, run, save, tempFolder } from "./run.ts";

const alice = { pages: { "1.xhtml": "<p>Alice sat.</p>" } };
const withFiles = (files: Files) => zip({ ...epubFiles(alice), ...files });
const encrypted = (...algorithms: string[]) =>
  `<encryption xmlns:enc="http://www.w3.org/2001/04/xmlenc#">${algorithms.map((algorithm) => `<enc:EncryptedData><enc:EncryptionMethod Algorithm="${algorithm}"/></enc:EncryptedData>`).join("")}</encryption>`;
const aes = "http://www.w3.org/2001/04/xmlenc#aes128-cbc";

async function refuses(content: Buffer | string, message: RegExp) {
  const result = await run(["inspect", await save(content)]);
  assert.equal(result.code, 1);
  assert.equal(result.out, "");
  assert.match(result.err, message);
  assert.deepEqual(await readdir(result.data), []);
}

test("refuses a file made to exhaust the computer, and says why", { timeout: 60_000 }, async () => {
  const pages = (count: number, body: string) => epub({ pages: Object.fromEntries(Array.from({ length: count }, (_, i) => [`${i}.xhtml`, body])) });
  await refuses(pages(1, "<i>".repeat(4_000)), /^book\.epub is damaged: OEBPS\/0\.xhtml has too many tags inside each other\./);
  await refuses(pages(1, " ".repeat(20_000_000)), /^book\.epub is damaged: OEBPS\/0\.xhtml is too large\./);
  await refuses(pages(3, " ".repeat(19_000_000)), /^book\.epub is damaged: it has too much text\./);
  await refuses(pages(2, "<b/>".repeat(2_600_000)), /^book\.epub is damaged: it has too many tags\./);
});

test("refuses authors and roles inside each other, whose text would be read again for each", { timeout: 10_000 }, async () => {
  const role = '<meta refines="#a" property="role">';
  const wrong: [string, string][] = [["<creator>", "</creator>"], [role, "</meta>"], [`<creator>${role}`, "</meta></creator>"], [`${role}<x><creator>`, "</creator></x></meta>"]];
  for (const [open, close] of wrong) {
    const metadata = `${open.repeat(200)}${"Ann ".repeat(200_000)}${close.repeat(200)}`;
    const opf = `<package><metadata>${metadata}</metadata><manifest><item id="p" href="0.xhtml"/></manifest><spine><itemref idref="p"/></spine></package>`;
    await refuses(withFiles({ "OEBPS/book.opf": opf, "OEBPS/0.xhtml": "<p>Alice sat.</p>" }), /^book\.epub is damaged: it has authors or roles inside each other\./);
  }
});

test("reads deeply nested tables without slowing down", { timeout: 10_000 }, async () => {
  assert.match((await inspect({ pages: { "1.xhtml": `${"<table><tr><td>".repeat(300)}Alice sat.` } })).out, /1 of 1 section, 2 words/);
});

test("reads a book with countless authors and roles, or contents deep inside each other, without slowing down", { timeout: 10_000 }, async () => {
  const opf = (metadata: string, item = "") =>
    `<package><metadata>${metadata}</metadata><manifest><item id="p" href="0.xhtml"/>${item}</manifest><spine><itemref idref="p"/></spine></package>`;
  const read = async (files: Files) => assert.match((await inspect({ pages: { "0.xhtml": "<p>Alice sat.</p>" }, files })).out, /1 of 1 section, 2 words/);
  // Reading every role again for each author, or every point again for each one around it, would take minutes.
  await read({ "OEBPS/book.opf": opf('<creator id="a">Ann</creator><meta refines="#a" property="role">ill</meta>'.repeat(10_000)) });
  await read({
    "OEBPS/book.opf": opf("", '<item id="n" href="toc.ncx" media-type="application/x-dtbncx+xml"/>'),
    "OEBPS/toc.ncx": `<ncx><navMap>${'<navPoint><content src="0.xhtml"/>'.repeat(900)}${"<b/>".repeat(300_000)}${"</navPoint>".repeat(900)}</navMap></ncx>`,
  });
});

test("says when there is no file", async () => {
  const relative = await run(["inspect", "nowhere/alice.epub"]);
  assert.equal(relative.err, `There is no file at ${join(process.cwd(), "nowhere/alice.epub")}.\n`);
  const result = await run(["inspect", "/nowhere/alice.epub"]);
  assert.equal(result.code, 1);
  assert.equal(result.err, "There is no file at /nowhere/alice.epub.\n");
});

test("says when a file is not an EPUB", async () => {
  await refuses("%PDF-1.7 ...", /^book\.epub is not an EPUB file\. It looks like a PDF\.$/m);
  await refuses("Down the rabbit-hole", /^book\.epub is not an EPUB file\.$/m);
  await refuses(zip({ "word/document.xml": "<w/>" }), /^book\.epub is not an EPUB file\.$/m);
});

test("says when a file is damaged", async () => {
  const whole = epub(alice);
  const flipped = Buffer.from(whole);
  flipped[whole.indexOf("Alice sat")] = 0x42;
  const { "OEBPS/1.xhtml": _, ...incomplete } = epubFiles(alice);
  await refuses("", /^book\.epub is damaged: it is empty\./);
  await refuses(whole.subarray(0, whole.length / 2), /^book\.epub is damaged: it is incomplete\. Try getting the file again\.$/m);
  await refuses(flipped, /^book\.epub is damaged: OEBPS\/1\.xhtml is corrupt\./);
  await refuses(zip(incomplete), /^book\.epub is damaged: OEBPS\/1\.xhtml is missing\./);
});

test("says who protected a file against copying", async () => {
  const encryption = { "META-INF/encryption.xml": encrypted(aes) };
  await refuses(withFiles({ ...encryption, "META-INF/rights.xml": '<rights xmlns="http://ns.adobe.com/adept"/>' }), /has copy protection \(Adobe DRM\), so awen cannot read it\. Use a copy without protection\./);
  await refuses(withFiles({ ...encryption, "META-INF/license.lcpl": "{}" }), /copy protection \(Readium LCP\)/);
  await refuses(withFiles({ ...encryption, "META-INF/sinf.xml": "<fairplay:sinf/>" }), /copy protection \(Apple FairPlay\)/);
  await refuses(withFiles({ "rights.xml": "<kdrm/>" }), /copy protection \(Kobo\)/);
  await refuses(withFiles(encryption), /has copy protection, so awen/);
});

test("says when a file has a password", async () => {
  const locked = epub(alice);
  const name = Buffer.from("META-INF/container.xml");
  const entry = locked.lastIndexOf(name) - 46;
  locked.writeUInt16LE(locked.readUInt16LE(entry + 8) | 1, entry + 8);
  locked.writeUInt32LE(locked.readUInt32LE(entry + 20) - 12, entry + 24); // encryption adds 12 bytes
  await refuses(locked, /has copy protection \(a password\)/);
});

test("opens a complete file with something after its end", async () => {
  for (const tail of ["\n", "\0".repeat(100)]) assert.equal((await inspect(Buffer.concat([epub(alice), Buffer.from(tail)]))).code, 0);
});

test("never sends a book's control characters to the terminal", async () => {
  const shown = await inspect({ pages: { "1.xhtml": "<p>Alice\x1b[2J sat.</p>" }, title: "Evil\x1b]0;x\x07" });
  assert.equal(shown.code, 0);
  assert.doesNotMatch(shown.out, /[\x1b\x07]/);
  const refused = await inspect(withFiles({ "META-INF/container.xml": '<container><rootfile full-path="x\x1b[31m"/></container>' }));
  assert.match(refused.err, /is damaged: x\[31m is missing/);
});

test("never lets a book's title change the direction of the text around it", async () => {
  const marks = [0x061c, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069].map((code) => String.fromCodePoint(code));
  const shown = await inspect({ pages: { "1.xhtml": `<p>${marks.join("Alice ")} sat.</p>` }, title: `Alice${marks.join("")} (retail)` });
  assert.match(shown.out, /^Alice \(retail\) \(en\)$/m);
  for (const mark of marks) assert.ok(!shown.out.includes(mark), `U+${mark.codePointAt(0)!.toString(16)}`);
});

test("opens a book that only hides its fonts", async () => {
  const fonts = encrypted("http://www.idpf.org/2008/embedding", "http://ns.adobe.com/pdf/enc#RC");
  assert.equal((await inspect(withFiles({ "META-INF/encryption.xml": fonts }))).code, 0);
});

test("says when a book is only pictures", async () => {
  await refuses(epub({ pages: { "1.xhtml": '<img src="1.png"/>' } }), /^book\.epub has no text to narrate\. Its pages may be images\.$/m);
});

test("says when it is given a folder", async () => {
  const folder = await tempFolder();
  const result = await run(["inspect", folder]);
  assert.equal(result.code, 1);
  assert.equal(result.out, "");
  assert.equal(result.err, `${folder} is a folder, not an EPUB file.\n`);
});

test("says why the system would not open a path", async () => {
  const path = await save(epub(alice));
  await chmod(path, 0o000);
  const result = await run(["inspect", path]);
  assert.equal(result.code, 1);
  assert.match(result.err, /^awen could not finish: EACCES: .*book\.epub/);
});

test("says when it cannot save", async () => {
  const data = await tempFolder();
  await chmod(data, 0o500);
  const result = await run(["inspect", await save(epub(alice))], { data });
  assert.equal(result.code, 1);
  assert.match(result.err, /EACCES/);
});

test("explains how to use it", async () => {
  const help = await run(["--help"]);
  assert.equal(help.code, 0);
  assert.match(help.out, /inspect <book\.epub>/);
  for (const args of [[], ["inspect"], ["inspect", "a", "b"], ["sing", "a"], ["inspect", "a", "--loud"]]) {
    const result = await run(args);
    assert.equal(result.code, 2);
    assert.match(result.err, /inspect <book\.epub>/);
  }
});

test("runs as a program, and keeps its files in the user's data folder", async () => {
  const home = await tempFolder();
  const program = new URL("../src/cli.ts", import.meta.url).pathname;
  const runProgram = (path: string, env: Record<string, string>) => promisify(execFile)(process.execPath, [program, "inspect", path], { env });
  const path = await save(epub(alice));
  const long = await save(epub({ pages: Object.fromEntries(Array.from({ length: 2000 }, (_, i) => [`${i}.xhtml`, `<p>${"Alice sat. ".repeat(20)}</p>`])) }));
  const { stdout } = await runProgram(path, { HOME: home, XDG_DATA_HOME: "relative" });
  assert.match(stdout, /Alice sat\./);
  assert.equal((await readdir(join(home, ".local/share/awen/books"))).length, 1);
  await runProgram(path, { HOME: home, XDG_DATA_HOME: join(home, "xdg") });
  assert.equal((await readdir(join(home, "xdg/awen/books"))).length, 1);
  const { stderr } = await promisify(exec)(`"${process.execPath}" "${program}" inspect "${long}" | head -1`, { env: { HOME: home, PATH: process.env.PATH } });
  assert.equal(stderr, "");
  await assert.rejects(runProgram("/nowhere", { HOME: home }), { code: 1 });
});
