import assert from "node:assert/strict";
import { test } from "node:test";
import { inspect, rows } from "./run.ts";
import { page } from "./make-epub.ts";

const li = (href: string, title: string, nested = "") => `<li><a href="${href}">${title}</a>${nested && `<ol>${nested}</ol>`}</li>`;
const rabbit = "<p>Alice was beginning to get very tired of sitting by her sister on the bank.</p>"; // 15 words
const words = (count: number) => `<p>${"word ".repeat(count)}</p>`;

test("lists every section with its title and word count", async () => {
  const result = await inspect({
    pages: { "1.xhtml": `<h1>Chapter I</h1>${rabbit}`, "2.xhtml": "<h1>Chapter II</h1><p>Curiouser and curiouser!</p>" },
    contents: li("1.xhtml", "Down the Rabbit-Hole") + li("2.xhtml", "The Pool of Tears"),
  });
  assert.equal(result.err, "");
  assert.equal(result.code, 0);
  assert.match(result.out, /^Alice's Adventures in Wonderland \(en\)$/m);
  assert.deepEqual(rows(result), ["[x] 17 Down the Rabbit-Hole", "[x] 5 The Pool of Tears"]);
});

test("finds several sections in one file, and one section across several files", async () => {
  const result = await inspect({
    pages: {
      "a.xhtml": `<div><h2><a id="one"></a>One</h2>${rabbit}<h2 id="two">Two</h2>${rabbit}</div>`,
      "b.xhtml": rabbit,
      "caf\u00e9 c.xhtml": rabbit,
    },
    contents: li("a.xhtml#one", "One") + li("a.xhtml#two", "Two") + li("caf%C3%A9%20c.xhtml", "Three"),
  });
  assert.deepEqual(rows(result), ["[x] 16 One", "[x] 31 Two", "[x] 15 Three"]);
});

test("lists nested chapters on their own, however long their part's introduction is", async () => {
  const result = await inspect({
    pages: { "a.xhtml": `<h1>Part One</h1>${words(80)}<h2 id="c1">I</h2>${rabbit}<h2 id="c2">II</h2>${rabbit}` },
    contents: li("a.xhtml", "Part One", li("a.xhtml#c1", "I") + li("a.xhtml#c2", "II")),
  });
  assert.deepEqual(rows(result), ["[x] 82 Part One", "[x] 16 I", "[x] 16 II"]);
});

test("reads the older NCX contents, and falls back to one section per file", async () => {
  const pages = { "1.xhtml": `<h1>One</h1>${rabbit}`, "2.xhtml": `<h1>Two</h1>${rabbit}` };
  const opf = `<package><metadata/><manifest><item id="p0" href="1.xhtml"/><item id="p1" href="2.xhtml"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/></manifest><spine toc="ncx"><itemref idref="p0"/><itemref idref="p1"/></spine></package>`;
  const ncx = `<ncx><navMap><navPoint><navLabel><text>Down the Rabbit-Hole</text></navLabel><content src="1.xhtml"/><navPoint><navLabel><text>The Pool of Tears</text></navLabel><content src="2.xhtml"/></navPoint></navPoint></navMap></ncx>`;
  assert.deepEqual(rows(await inspect({ pages, files: { "OEBPS/book.opf": opf, "OEBPS/toc.ncx": ncx } })), ["[x] 16 Down the Rabbit-Hole", "[x] 16 The Pool of Tears"]);
  assert.deepEqual(rows(await inspect({ pages })), ["[x] 16 One", "[x] 16 Two"]);
});

test("proposes chapters, foreword and preface, and leaves out cover, copyright, contents and index", async () => {
  const titles = ["Cover", "Front Cover", "Title Page", "Copyright \u00a9 2020", "Copyright Notice", "Detailed Contents", "Foreword by Jane Smith", "Preface to the Second Edition", "Chapter 1", "The Cover-Up", "Index of Names", "Index"];
  const result = await inspect({
    pages: Object.fromEntries(titles.map((_, i) => [`${i}.xhtml`, rabbit])),
    contents: titles.map((title, i) => li(`${i}.xhtml`, title)).join(""),
  });
  assert.deepEqual(rows(result).filter((row) => row.startsWith("[x]")), ["[x] 15 Foreword by Jane Smith", "[x] 15 Preface to the Second Edition", "[x] 15 Chapter 1", "[x] 15 The Cover-Up"]);
  assert.equal(rows(result).length, titles.length);
});

test("believes what the file says a section is before its title", async () => {
  const result = await inspect({
    pages: { "1.xhtml": `<section epub:type="copyright-page">${rabbit}</section>`, "2.xhtml": `<section role="doc-chapter">${rabbit}</section>`, "3.xhtml": rabbit },
    contents: li("1.xhtml", "Derechos") + li("2.xhtml", "Notes") + li("3.xhtml", "Extras"),
    spine: { "3.xhtml": 'linear="no"' },
  });
  assert.deepEqual(rows(result), ["[ ] 15 Derechos", "[x] 15 Notes", "[ ] 15 Extras"]);
});

test("finds a preface and a contents page that the contents list leaves out", async () => {
  const result = await inspect({
    pages: { "1.xhtml": `<p>Printed in London</p><h2>PREFACE.</h2>${rabbit}<p><b>CONTENTS</b></p><p>Loomings</p><h2 id="c1">Chapter 1</h2>${rabbit}<h3>Contents</h3><p>A list</p><h3>The bank</h3>${rabbit}` },
    contents: li("1.xhtml#c1", "Chapter 1"),
  });
  assert.deepEqual(rows(result), ["[ ] 3 Printed in London", "[x] 16 PREFACE.", "[ ] 2 CONTENTS", "[x] 17 Chapter 1", "[ ] 3 Contents", "[x] 17 The bank"]);
});

test("leaves out a list of links and a title page whatever they are called", async () => {
  const links = Array.from({ length: 10 }, (_, i) => `<p><a href="3.xhtml#c${i}">Canto ${i}</a></p>`).join("");
  const result = await inspect({
    pages: { "1.xhtml": "<h1>ALICE'S ADVENTURES IN WONDERLAND</h1><p>by Lewis Carroll</p>", "2.xhtml": links, "3.xhtml": rabbit },
    contents: li("1.xhtml", "ALICE&#8217;S ADVENTURES IN WONDERLAND") + li("2.xhtml", "BOOKS") + li("3.xhtml", "Wonderland"),
  });
  assert.deepEqual(rows(result), ["[ ] 7 ALICE\u2019S ADVENTURES IN WONDERLAND", "[ ] 20 BOOKS", "[x] 15 Wonderland"]);
});

test("still proposes a book whose contents only list the license", async () => {
  const result = await inspect({
    pages: { "1.xhtml": `<h1>One</h1>${words(600)}`, "2.xhtml": rabbit },
    contents: li("2.xhtml", "THE FULL PROJECT GUTENBERG LICENSE"),
  });
  assert.deepEqual(rows(result), ["[x] 601 One", "[ ] 15 THE FULL PROJECT GUTENBERG LICENSE"]);
});

test("reads pages in old encodings, and a page that names the wrong one", async () => {
  const latin = Buffer.from(page("<p>Caf\u00e9 one</p>").replace(/<\?xml.*?\?>/, ""), "latin1");
  const wrong = page("<p>Caf\u00e9 two</p>").replace(/<\?xml.*?\?>/, "").replace("<title/>", '<meta charset="iso-8859-1"/>');
  const result = await inspect({ pages: { "1.xhtml": "", "2.xhtml": "" }, files: { "OEBPS/1.xhtml": latin, "OEBPS/2.xhtml": wrong } });
  assert.deepEqual(rows(result), ["[x] 2 Caf\u00e9 one", "[x] 2 Caf\u00e9 two"]);
});
