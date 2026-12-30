import assert from "node:assert/strict";
import { test } from "node:test";
import stringWidth from "fast-string-width";
import { inspect, rows, savedBook } from "./run.ts";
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
  const titles = ["Cover", "Front Cover", "Title Page", "Copyright \u00a9 2020", "Copyright Notice", "Detailed Contents", "Foreword by Jane Smith", "Preface to the Second Edition", "Chapter 1", "The Cover-Up", "The Box and Its Contents", "Copyright and Fair Use", "Index of Names", "Index to Volume 1", "The Index", "Cover Image"];
  const result = await inspect({
    pages: Object.fromEntries(titles.map((_, i) => [`${i}.xhtml`, rabbit])),
    contents: titles.map((title, i) => li(`${i}.xhtml`, title)).join(""),
  });
  assert.deepEqual(rows(result).filter((row) => row.startsWith("[x]")), ["[x] 15 Foreword by Jane Smith", "[x] 15 Preface to the Second Edition", "[x] 15 Chapter 1", "[x] 15 The Cover-Up", "[x] 15 The Box and Its Contents", "[x] 15 Copyright and Fair Use"]);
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

test("finds chapters whose contents entry points at the whole page", async () => {
  const chapter = (id: string) => page(`<h1>${id}</h1>${rabbit}`).replace("<body>", `<body id="${id}">`);
  const result = await inspect({
    pages: { "1.xhtml": "<p>Cover</p>", "2.xhtml": "", "3.xhtml": "" },
    contents: li("1.xhtml", "Cover") + li("2.xhtml#c1", "One") + li("3.xhtml#c2", "Two"),
    files: { "OEBPS/2.xhtml": chapter("c1"), "OEBPS/3.xhtml": chapter("c2") },
  });
  assert.deepEqual(rows(result), ["[ ] 1 Cover", "[x] 16 One", "[x] 16 Two"]);
});

test("what a page says it is holds for every section in it", async () => {
  const index = page('<h1 id="a">A</h1><p>apple 1</p><h2 id="b">B</h2><p>bank 2</p>').replace("<body>", '<body epub:type="index">');
  const result = await inspect({
    pages: { "1.xhtml": rabbit, "2.xhtml": "" },
    contents: li("1.xhtml", "One") + li("2.xhtml#a", "A") + li("2.xhtml#b", "B"),
    files: { "OEBPS/2.xhtml": index },
  });
  assert.deepEqual(rows(result), ["[x] 15 One", "[ ] 3 A", "[ ] 3 B"]);
});

test("keeps chapters listed under the contents page, and leaves out what an appendix holds", async () => {
  const result = await inspect({
    pages: { "1.xhtml": "<h1>Contents</h1>", "2.xhtml": rabbit, "3.xhtml": rabbit, "4.xhtml": rabbit },
    contents: li("1.xhtml", "CONTENTS:", li("2.xhtml", "Of the Nature of Flatland")) + li("3.xhtml", "Appendix", li("4.xhtml", "Tables of Distances")),
  });
  assert.deepEqual(rows(result), ["[ ] 1 CONTENTS:", "[x] 15 Of the Nature of Flatland", "[ ] 15 Appendix", "[ ] 15 Tables of Distances"]);
});

test("an unlisted page that goes on with a chapter stays in it", async () => {
  const result = await inspect({
    pages: { "1.xhtml": rabbit, "2.xhtml": "<p>She opened the box and saw the contents.</p>" },
    contents: li("1.xhtml", "One"),
  });
  assert.deepEqual(rows(result), ["[x] 23 One"]);
});

test("counts a picture that is a page of its own, without reading its bytes", async () => {
  const files = { "OEBPS/book.opf": `<package><metadata/><manifest><item id="c" href="c.jpg" media-type="image/jpeg"/><item id="p" href="1.xhtml"/></manifest><spine><itemref idref="c"/><itemref idref="p"/></spine></package>`, "OEBPS/c.jpg": Buffer.from("JFIF ABC") };
  const result = await inspect({ pages: { "1.xhtml": rabbit }, files });
  assert.match(result.out, /\[ \] +0 {2}Cover .*1 image/);
  assert.match(result.out, /^1 of 2 sections, 15 words/m);
});

test("keeps chapters listed under the title page, however it is written", async () => {
  for (const title of ["Titlepage", "Half-Title", "Halftitle Page", "Title Page"]) {
    const result = await inspect({ pages: { "1.xhtml": "<p>Alice</p>", "2.xhtml": rabbit }, contents: li("1.xhtml", title, li("2.xhtml", "One")) });
    assert.deepEqual(rows(result), [`[ ] 1 ${title}`, "[x] 15 One"]);
  }
});

test("judges a section by all its text, including the pages that the contents do not mention", async () => {
  const book = await inspect({
    pages: { "1.xhtml": "<h1>Alice</h1>", "2.xhtml": words(300), "3.xhtml": `<h2>II</h2>${words(300)}` },
    contents: li("1.xhtml", "Alice"),
    title: "Alice",
  });
  assert.deepEqual(rows(book), ["[x] 602 Alice"]);

  const links = Array.from({ length: 10 }, (_, i) => `<p><a href="1.xhtml#c${i}">Canto ${i}</a></p>`).join("");
  const list = await inspect({ pages: { "1.xhtml": links, "2.xhtml": words(300) }, contents: li("1.xhtml", "Songs") });
  assert.deepEqual(rows(list), ["[x] 320 Songs"]);
  const split = await inspect({ pages: { "1.xhtml": "<h1>Songs</h1>", "2.xhtml": links, "3.xhtml": `<h1>One</h1>${rabbit}` }, contents: li("1.xhtml", "Songs") });
  assert.deepEqual(rows(split), ["[ ] 21 Songs", "[x] 16 One"]);
});

const linked = (texts: string[]) => texts.map((text, i) => `<a href="1.xhtml#c${i}">${text}</a>`).join("<br/>");
const romans = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

test("recognizes a list of links of one word each", async () => {
  for (const texts of [romans, romans.map((_, i) => `${i + 1}`), romans.map((_, i) => `Canto${"abcdefghij"[i]}`)]) {
    const result = await inspect({ pages: { "1.xhtml": `<p>${linked(texts)}</p>`, "2.xhtml": rabbit }, contents: li("1.xhtml", "Songs") + li("2.xhtml", "One") });
    assert.deepEqual(rows(result), ["[ ] 10 Songs", "[x] 15 One"], texts[0]);
  }
  const split = await inspect({ pages: { "1.xhtml": `<p>${linked(romans.map(() => "<b>Can</b>to"))} ${"word ".repeat(11)}</p>` }, contents: li("1.xhtml", "Songs") });
  assert.deepEqual(rows(split), ["[x] 21 Songs"]);
});

test("a list of links is left out even when it starts like a preface, unless the file says what it is", async () => {
  const list = `<p>${linked(romans)}</p>`;
  const contents = li("2.xhtml", "One");
  for (const start of ["<p>PREFACE.</p>", "<h2>PREFACE.</h2>"]) {
    assert.deepEqual(rows(await inspect({ pages: { "1.xhtml": start + list, "2.xhtml": rabbit }, contents })), ["[ ] 11 PREFACE.", "[x] 15 One"], start);
  }
  const declared = await inspect({ pages: { "1.xhtml": `<section epub:type="preface"><h2>PREFACE.</h2>${list}</section>`, "2.xhtml": rabbit }, contents });
  assert.deepEqual(rows(declared), ["[x] 11 PREFACE.", "[x] 15 One"]);
});

test("a cover or title page as long as a chapter is narrated", async () => {
  for (const title of ["Cover", "Titlepage", "Half-Title"]) {
    const book = (count: number) => inspect({ pages: { "1.xhtml": "<p>Alice</p>", "2.xhtml": words(count) }, contents: li("1.xhtml", title) });
    assert.deepEqual(rows(await book(498)), [`[ ] 499 ${title}`]);
    assert.deepEqual(rows(await book(499)), [`[x] 500 ${title}`]);
  }
  const copyright = await inspect({ pages: { "1.xhtml": words(600), "2.xhtml": rabbit }, contents: li("1.xhtml", "Copyright") + li("2.xhtml", "One") });
  assert.deepEqual(rows(copyright), ["[ ] 600 Copyright", "[x] 15 One"]);
  const declared = await inspect({ pages: { "1.xhtml": `<section epub:type="cover">${words(600)}</section>`, "2.xhtml": rabbit }, contents: li("1.xhtml", "Cover") + li("2.xhtml", "One") });
  assert.deepEqual(rows(declared), ["[ ] 600 Cover", "[x] 15 One"]);
  const headed = await inspect({ pages: { "1.xhtml": "<p>Alice</p>", "2.xhtml": words(600), "3.xhtml": `<h2>II</h2>${rabbit}` }, contents: li("1.xhtml", "Cover") });
  assert.deepEqual(rows(headed), ["[x] 601 Cover", "[x] 16 II"]);
});

test("lines up titles by the space they take on screen, and never cuts a character", async () => {
  const farmer = "\u{1f469}\u200d\u{1f33e}";
  const titles = ["One", "\u4e0d\u601d\u8b70\u306e\u56fd\u306e\u30a2\u30ea\u30b9", "\uc774\uc0c1\ud55c \ub098\ub77c", `${farmer} Farm`, "Cafe\u0301", "\u6f22".repeat(80), farmer.repeat(80), "a".repeat(120), "e\u0301".repeat(120)];
  const picture = '<img src="a.png"/>';
  const result = await inspect({ pages: Object.fromEntries(titles.map((_, i) => [`${i}.xhtml`, rabbit + picture])), contents: titles.map((title, i) => li(`${i}.xhtml`, title)).join("") });
  const lines = result.out.split("\n").filter((line) => line.endsWith("1 image"));
  assert.equal(lines.length, titles.length);
  assert.deepEqual([...new Set(lines.map((line) => stringWidth(line.replace(/1 image$/, ""))))].length, 1);
  assert.ok(stringWidth(lines[0]!) <= 100);
  assert.match(lines[5]!, /  \u6f22+\u2026\u6f22{4} /);
  assert.match(lines[6]!, /  (\u{1f469}|\u{1f33e})+\u2026(\u{1f469}|\u{1f33e}){4} /u);
  assert.match(lines[8]!, /  \u00e9+\u2026\u00e9{8} /);
});

test("shows emoji and accents in the only way that every terminal gives the same width", async () => {
  const shown = async (title: string) => (await inspect({ pages: { "1.xhtml": rabbit }, contents: li("1.xhtml", title) })).out.split("\n").find((line) => line.includes("[x]"))!.slice(15);
  assert.equal(await shown("\u{1f469}\u200d\u{1f469}\u200d\u{1f467} One"), "\u{1f469}\u{1f469}\u{1f467} One");
  assert.equal(await shown("\u{1f469}\u{1f3fd}\u200d\u{1f33e} \u2764\ufe0f\u200d\u{1f525} 1\ufe0f\u20e3"), "\u{1f469}\u{1f33e} \u2764\u{1f525} 1\u20e3");
  assert.equal(await shown("\u{1f1ec}\u{1f1e7} One"), "\u{1f1ec}\u{1f1e7} One");
  assert.equal(await shown("\u0915\u094d\u200d\u0937 \u0645\u06cc\u200c\u0631\u0648\u062f"), "\u0915\u094d\u200d\u0937 \u0645\u06cc\u200c\u0631\u0648\u062f");
  const korean = "\uc774\uc0c1\ud55c \ub098\ub77c";
  assert.equal(await shown(korean.normalize("NFD")), korean);
});

test("gives vowel signs that take a column of their own that column", async () => {
  // GNOME Terminal and GNU screen show these in 14, 8 and 8 columns. The last one is a letter with a tone mark, both of them wide.
  const titles = { "\u0939\u093f\u0928\u094d\u0926\u0940 \u0915\u0940 \u0915\u093f\u0924\u093e\u092c": 14, "\u09ac\u09be\u0982\u09b2\u09be \u09ac\u0987": 8, "\u0ba4\u0bae\u0bbf\u0bb4\u0bcd \u0ba8\u0bc2\u0bb2\u0bcd": 8, "\u1112\u302e": 4 };
  const names = [...Object.keys(titles), "a".repeat(20)];
  const result = await inspect({ pages: Object.fromEntries(names.map((_, i) => [`${i}.xhtml`, `${rabbit}<img src="a.png"/>`])), contents: names.map((name, i) => li(`${i}.xhtml`, name)).join("") });
  for (const [title, width] of Object.entries(titles)) assert.ok(result.out.includes(`  ${title}${" ".repeat(20 - width)}  1 image\n`), `${title} takes ${width}`);
});

test("a title taken from the text is never cut in the middle of a character", async () => {
  for (const character of ["\u{1f469}\u200d\u{1f33e}", "\u{1f1ec}\u{1f1e7}", "e\u0323\u0301"]) {
    const title = async (count: number) => (await savedBook((await inspect({ pages: { "1.xhtml": `<p>x${character.repeat(count)}</p>` } })).data)).sections[0]!.title;
    assert.equal(await title(49), `x${character.repeat(49)}`);
    assert.equal(await title(50), `x${character.repeat(48)}\u2026`);
  }
});

test("a chapter after a short title page is a section of its own", async () => {
  const result = await inspect({ pages: { "1.xhtml": "<h1>Alice</h1>", "2.xhtml": `<h2>I</h2>${rabbit}` }, contents: li("1.xhtml", "Alice"), title: "Alice" });
  assert.deepEqual(rows(result), ["[ ] 1 Alice", "[x] 16 I"]);
});

test("when several contents entries point to the same place, the one that is narrated names it", async () => {
  const pages = { "1.xhtml": `<h1 id="a">I</h1>${rabbit}` };
  for (const target of ["1.xhtml", "1.xhtml#a", "1.xhtml#broken"]) {
    assert.deepEqual(rows(await inspect({ pages, contents: li(target, "Cover") + li(target, "Chapter 1") + li(target, "Chapter 2") })), ["[x] 16 Chapter 1"], target);
  }
  assert.deepEqual(rows(await inspect({ pages, title: "Alice", contents: li("1.xhtml", "Alice") + li("1.xhtml", "Chapter 1") })), ["[x] 16 Chapter 1"]);
  assert.deepEqual(rows(await inspect({ pages, contents: li("1.xhtml", "Cover") + li("1.xhtml", "Copyright") })), ["[ ] 16 Cover"]);
});

test("finds a preface with a small heading in what would be left out, and leaves one inside a chapter alone", async () => {
  const front = await inspect({ pages: { "1.xhtml": `<p>Printed in London</p><h3>Preface</h3>${rabbit}`, "2.xhtml": rabbit }, contents: li("2.xhtml", "One") });
  assert.deepEqual(rows(front), ["[ ] 3 Printed in London", "[x] 16 Preface", "[x] 15 One"]);
  const listed = await inspect({ pages: { "1.xhtml": "<p>Copyright</p>", "2.xhtml": `<p>Printed in London</p><h5>Foreword</h5>${rabbit}` }, contents: li("1.xhtml", "Copyright") });
  assert.deepEqual(rows(listed), ["[ ] 4 Copyright", "[x] 16 Foreword"]);
  const chapter = await inspect({ pages: { "1.xhtml": `<h1>One</h1>${rabbit}<h3>Introduction</h3>${rabbit}<h3>Notes</h3>${rabbit}` }, contents: li("1.xhtml", "One") });
  assert.deepEqual(rows(chapter), ["[x] 48 One"]);
});

test("knows the other names of what is left out, and narrates chapters that only look like them", async () => {
  const left = ["Appendices", "Appendixes", "Selected Bibliography", "Annotated Bibliography", "Glossary of Terms", "About the Authors", "Notes to Chapter 1", "Notes to Part One", "Notes to the Introduction", "List of Illustrations and Tables", "List of Maps, Figures and Tables", "Acknowledgments and Notes", "Notes and Bibliography"];
  const narrated = ["Notes from Underground", "Notes to Myself", "Notes on a Scandal", "Notes on the Text", "Notes on Part-Time Work", "About the Author's Dog", "About the Authors We Loved", "Glossary of Heartbreak", "A Bibliography of Dreams", "Acknowledgments and Regrets", "Notes and Queries", "List of Illustrations and Lies", "The List of Tables", "Appended"];
  const titles = [...left, ...narrated];
  const result = await inspect({ pages: Object.fromEntries(titles.map((_, i) => [`${i}.xhtml`, rabbit])), contents: titles.map((title, i) => li(`${i}.xhtml`, title)).join("") });
  assert.deepEqual(rows(result), [...left.map((title) => `[ ] 15 ${title}`), ...narrated.map((title) => `[x] 15 ${title}`)]);
});

test("reads every encoding a page can name, and ignores one that cannot be right", async () => {
  const body = "<p>Caf\u00e9 \u017e</p>";
  const plain = page(body).replace(/<\?xml.*?\?>\n/, "");
  const declare = (encoding: string, text = plain) => `<?xml version="1.0" encoding="${encoding}"?>${text}`;
  const iso2 = (text: string) => Buffer.from(text.replace("\u017e", "\u00be"), "latin1"); // ISO 8859-2 has \u017e at BE
  const pages: Record<string, Buffer> = {
    mark16: Buffer.from(`\ufeff${plain}`, "utf16le"),
    mark8: Buffer.from(`\ufeff${declare("iso-8859-1")}`),
    declared: iso2(declare("iso-8859-2")),
    meta: iso2(plain.replace("<title/>", '<meta charset="iso-8859-2"/>')),
    wrongMeta: Buffer.from(plain.replace("<title/>", '<meta charset="iso-8859-1"/>')),
    unknown: Buffer.from(declare("no-such-encoding")),
    false16: Buffer.from(declare("utf-16")),
    false16odd: Buffer.from(declare("utf-16", `${plain} `)),
  };
  for (const [name, content] of Object.entries(pages)) {
    assert.deepEqual(rows(await inspect({ pages: { "1.xhtml": "" }, files: { "OEBPS/1.xhtml": content } })), ["[x] 2 Caf\u00e9 \u017e"], name);
  }
  const windows = Buffer.from(plain.replace("\u017e", "\u0092s"), "latin1");
  assert.deepEqual(rows(await inspect({ pages: { "1.xhtml": "" }, files: { "OEBPS/1.xhtml": windows } })), ["[x] 2 Caf\u00e9 \u2019s"]);
});
