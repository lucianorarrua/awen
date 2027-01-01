import assert from "node:assert/strict";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { toBook, type Section } from "../src/book.ts";
import { chapterKeys } from "../src/chapter.ts";
import { epubReader } from "../src/epub/reader.ts";
import { expectImages, illustrating } from "../src/illustrations.ts";
import { UnusableImage, type Illustration, type Picture, type Progress } from "../src/ports.ts";
import { installVoice } from "./fake-voice.ts";
import { epub, type EpubOptions, type Files } from "./make-epub.ts";
import { BLACK, CLEAR, FORMATS, inked, photo, png } from "./make-image.ts";
import { openPackage, type ImageInFile } from "./packages.ts";
import { acceptFormulas, inspect, run, save, savedBook, tempFolder, withClaude, type Options } from "./run.ts";

const INLINE = inked(78, 60, { left: 10, top: 12, width: 50, height: 30 }, BLACK, CLEAR);
const WIDE = inked(600, 90, { left: 200, top: 20, width: 240, height: 48 }, BLACK, CLEAR);
const DRAWING = inked(300, 200, { left: 20, top: 20, width: 200, height: 100 }, [20, 90, 200], CLEAR);
const PHOTO = photo(64, 48);
const images = (found: Files): Files => Object.fromEntries(Object.entries(found).map(([name, data]) => [`OEBPS/art/${name}`, data]));
const art = images({ "inline.png": INLINE, "wide.png": WIDE, "drawing.png": DRAWING, "photo.png": PHOTO });

const bookOf = async (options: EpubOptions) => toBook(await epubReader.read(await save(epub(options))));
/** The only section of a book with one page. */
const sectionOf = async (body: string): Promise<Section> => {
  const { sections } = await bookOf({ pages: { "1.xhtml": body } });
  assert.equal(sections.length, 1);
  return sections[0]!;
};
const nameOf = ({ source }: Picture) => source?.replace(/^.*\//, "").replace(/\..*$/, "");
const named = (shown: Illustration) => (shown.type === "image" ? `${shown.formula ? "formula" : "image"} ${nameOf(shown)}` : shown.type === "formula" ? (shown.line?.text ?? `(${shown.unsupported})`) : shown.type === "caption" ? `caption ${shown.caption.text}` : "table");
/** The text of a section with what it shows in its place: `[…]` inside a sentence, or on a line of its own. */
function layoutOf({ blocks, illustrations: { inside, between } }: Section): string[] {
  const at = (index: number) => between.filter(({ before }) => before === index).map(({ shown }) => `[${named(shown)}]`);
  const written = blocks.map((block) => block.map(({ at, text }) => (inside.get(at)?.shown ?? []).reduceRight((all, { offset, shown }) => [...all.slice(0, offset), `[${named(shown)}]`, ...all.slice(offset)], [...text]).join("")).join(" / "));
  return [...written.flatMap((text, i) => [...at(i), text]), ...at(blocks.length)];
}
const img = (name: string, attributes = "") => `<img src="art/${name}.png" ${attributes}/>`;

/** Generates every chapter of a book into a package, and opens it. */
async function packaged(book: EpubOptions, options: Options = {}) {
  const file = await save(epub(book));
  const data = options.data ?? (await run(["inspect", file], { keys: ["\r"] })).data;
  if (!options.data) {
    await installVoice(data);
    await run(["narrator", file, "--choose", "savannah"], { data });
    await acceptFormulas(file, data);
  }
  const path = join(await tempFolder(), "out.awen");
  const again = async (more: Options = {}) => ({ ...(await run(["generate", file, "--translate-to", "es", "--chapters", "all", "--output", path], { data, ...more })), ...(await openPackage(path)) });
  return { ...(await again(options)), again };
}

test("puts an image inside the sentence where it is", async () => {
  const layout = async (body: string) => layoutOf(await sectionOf(body));
  assert.deepEqual(await layout(`<p>Let ${img("x")} be one. It is${img("y")}.</p>`), ["Let [formula x]be one. / It is[formula y]."]);
  // Between two sentences it goes with the next one, however the spaces fall.
  for (const between of [`One. ${img("x")} Two.`, `One. ${img("x")}Two.`, `One.${img("x")} Two.`]) assert.deepEqual(await layout(`<p>${between}</p>`), ["One. / [formula x]Two."]);
  assert.deepEqual(await layout(`<p>${img("x")} One. Two. ${img("y")}</p>`), ["[formula x]One. / Two.[formula y]"]);
  assert.deepEqual(await layout(`<p>😀 A${img("x")}${img("y")} b.</p>`), ["😀 A[formula x][formula y] b."]);
});

test("puts any other image between the blocks around it", async () => {
  assert.deepEqual(layoutOf(await sectionOf(`${img("a")}<p>One.</p><p>${img("b")}</p><div>${img("c")}${img("d")}</div><p>Two.</p><p>* ${img("e")} *</p>`)), [
    "[image a]",
    "One.",
    "[image b]",
    "[image c]",
    "[image d]",
    "Two.",
    "[formula e]",
  ]);
  // The number of a printed page is not text that an image shares its block with.
  assert.deepEqual(layoutOf(await sectionOf(`<p>One.</p><p><span epub:type="pagebreak">12</span>${img("a")}</p>`)), ["One.", "[image a]"]);
});

test("a figure keeps its images together, and its caption goes with the last", async () => {
  const caption = "<figcaption>Words at 10<sup>3</sup> feet</figcaption>";
  for (const figure of [`${img("a")}${img("b")}${caption}`, `${caption}<div>${img("a")}</div><div>${img("b")}</div>`]) {
    const { illustrations, blocks } = await sectionOf(`<p>One.</p><figure class="equation">${figure}</figure><p>Two.</p>`);
    assert.deepEqual(blocks.flat().map(({ text }) => text), ["One.", "Two."]);
    assert.deepEqual(illustrations.between.map(({ before, shown }) => [before, named(shown), shown.type !== "formula" && shown.caption]), [
      [1, "image a", undefined],
      [1, "image b", { text: "Words at 103 feet", scripts: [{ from: 11, to: 12, type: "sup" }] }],
    ]);
  }
});

test("what a figure shows stays in order with its text, and a formula takes its caption too", async () => {
  const x = "<math><mi>x</mi></math>";
  assert.deepEqual(layoutOf(await sectionOf(`<figure>Before. ${img("a")} After.</figure>`)), ["Before. / After.", "[image a]"]);
  assert.deepEqual(layoutOf(await sectionOf(`<p>One.</p><figure>${img("a")} After.</figure>`)), ["One.", "[image a]", "After."]);
  assert.deepEqual(layoutOf(await sectionOf(`<p>One.</p><figure><div>${x}${img("a")}</div></figure>`)), ["One.", "[x]", "[image a]"]);
  for (const math of [x, '<math altimg="art/a.png"><mtable/></math>']) {
    const { illustrations } = await sectionOf(`<p>One.</p><figure>${math}<figcaption>Why</figcaption></figure>`);
    assert.deepEqual(illustrations.between.map(({ shown }) => shown.caption), [{ text: "Why" }]);
  }
});

test("a caption whose figure shows nothing that takes it is not lost in silence", async () => {
  const figures: [string, string[]][] = [
    ["<pre>x = 1</pre>", ["x = 1", "[caption Listing 1]"]],
    ["<table><tr><td>a</td></tr></table>", ["a", "[caption Listing 1]"]],
    ["<p>Let <math><mi>x</mi></math> be.</p>", ["Let [x]be.", "[caption Listing 1]"]],
    [`<figure>${img("a")}</figure>`, ["[image a]"]],
  ];
  for (const [inside, layout] of figures) {
    const section = await sectionOf(`<p>One.</p><figure>${inside}<figcaption>Listing 1</figcaption></figure><p>Two.</p>`);
    assert.deepEqual(layoutOf(section), ["One.", ...layout, "Two."]);
  }
  const { code, out, chapters } = await packaged({ pages: { "1.xhtml": "<p>One.</p><figure><pre>x = 1</pre><figcaption>Listing 1</figcaption></figure>" } });
  assert.equal(code, 0);
  assert.match(out, /One thing that the book shows is not in the package:\n  Chapter 1  a caption, "Listing 1": its figure has no image, table or formula apart from its text\n/);
  assert.deepEqual(chapters[0]!.blocks.map(({ type }) => type), ["text", "text"]);
});

test("the number of a printed page is not in a caption or a cell", async () => {
  const number = '<span class="pagenum">77</span>';
  const { illustrations } = await sectionOf(`<p>One.</p><table><caption>Si${number}zes</caption><tr><td>x${number}</td><td>y</td></tr></table>`);
  assert.deepEqual(illustrations.between[0]!.shown, { type: "table", caption: { text: "Sizes" }, rows: [{ cells: [{ text: "x" }, { text: "y" }] }] });
});

test("a table is in the order it is seen, and no cell goes past its head", async () => {
  const row = (name: string, attributes = "") => `<tr><td ${attributes}>${name}</td><td>1</td></tr>`;
  const { illustrations } = await sectionOf(`<p>One.</p><table><thead>${row("head", 'rowspan="0"')}</thead><tfoot>${row("foot")}</tfoot><tbody>${row("a")}${row("b", 'rowspan="9"')}</tbody></table>`);
  const [{ shown }] = illustrations.between as [(typeof illustrations.between)[0]];
  assert.ok(shown.type === "table");
  assert.deepEqual(shown.rows.map(({ cells }) => [cells[0]!.text, cells[0]!.rows]), [["head", undefined], ["a", undefined], ["b", undefined], ["foot", undefined]]);
});

test("a figure inside another keeps its caption, and the last one takes both", async () => {
  const inner = (name: string) => `<figure>${img(name)}<figcaption>${name}<sub>1</sub></figcaption></figure>`;
  const { illustrations } = await sectionOf(`<p>One.</p><figure>${inner("a")}${inner("b")}<figcaption>Both <sub>2</sub></figcaption></figure>`);
  assert.deepEqual(illustrations.between.map(({ shown }) => shown.type !== "formula" && shown.caption), [
    { text: "a1", scripts: [{ from: 1, to: 2, type: "sub" }] },
    { text: "b1 Both 2", scripts: [{ from: 1, to: 2, type: "sub" }, { from: 8, to: 9, type: "sub" }] },
  ]);
});

test("says which images are formulas", async () => {
  const kinds: [string, "formula" | "image"][] = [
    [`<p>${img("x")}</p>`, "image"],
    [`<p>${img("x", 'role="math"')}</p>`, "formula"],
    [`<p>${img("x", 'data-tex="x"')}</p>`, "formula"],
    [`<p>${img("x", 'class="inline-Math"')}</p>`, "formula"],
    [`<div class="EquDiv SB">${img("x")}</div>`, "formula"],
    [`<div class="displayequation">${img("x")}</div>`, "formula"],
    [`<p class="equal sequence">${img("x")}</p>`, "image"],
    [`<p>Hence ${img("x")}</p>`, "formula"],
    [`<figure class="math">${img("x", 'class="equation"')}</figure>`, "image"],
  ];
  for (const [body, kind] of kinds) {
    const section = await sectionOf(`<p>One.</p>${body}`);
    assert.equal(layoutOf(section).join("").includes(`[${kind} x]`), true, body);
    assert.deepEqual([section.unread.formulas, section.unread.images], kind === "formula" ? [1, 0] : [0, 1], body);
  }
  const whole = await bookOf({ pages: {}, files: { "OEBPS/book.opf": '<package><manifest><item id="p" href="1.xhtml"/></manifest><spine><itemref idref="p"/></spine></package>', "OEBPS/1.xhtml": `<html><body class="math-book">${img("x")}<p>One.</p></body></html>` } });
  assert.deepEqual(layoutOf(whole.sections[0]!), ["[image x]", "One."]);
});

test("leaves out decoration and what footnotes show", async () => {
  const note = `<a epub:type="noteref" href="#n">${img("mark")}</a>`;
  assert.deepEqual(layoutOf(await sectionOf(`<p>One${note}.</p>${img("line", 'role="presentation"')}<aside epub:type="footnote" id="n"><p>Note ${img("x")}</p><table><tr><td>1</td><td>2</td></tr></table></aside>`)), ["One."]);
});

test("carries the description that the book gives, and only when it gives one", async () => {
  const { illustrations } = await sectionOf(`${img("a", 'alt="A  tall\n hat"')}${img("b", 'alt=""')}<svg role="img"><title>A door</title><image xlink:href="art/c.png"/></svg><p>One.</p>`);
  assert.deepEqual(illustrations.between.map(({ shown }) => shown.type === "image" && shown.description), ["A tall hat", undefined, "A door"]);
});

test("an SVG drawing is shown only when all it has is an image", async () => {
  const sources = async (svg: string) => (await sectionOf(`<p>One.</p>${svg}`)).illustrations.between.map(({ shown }) => shown.type === "image" && shown.source);
  assert.deepEqual(await sources('<svg viewBox="0 0 1 1"><g><image xlink:href="art/a.png" width="1"/></g></svg>'), ["OEBPS/art/a.png"]);
  assert.deepEqual(await sources('<svg><image href="art/a.png"/></svg>'), ["OEBPS/art/a.png"]);
  for (const drawn of ["<path/>", '<image href="a.png"/><image href="b.png"/>', '<image href="a.png"/><text>A</text>', "<script>1</script>", ""]) assert.deepEqual(await sources(`<svg>${drawn}</svg>`), [undefined]);
});

test("a table keeps its rows, its headers and what is raised in its cells", async () => {
  const { illustrations, blocks } = await sectionOf(`<p>One.</p><table><caption>Sizes of H<sub>2</sub>O</caption>
    <thead><tr><td colspan="2">Head</td><td>C</td></tr></thead>
    <tbody><tr><th rowspan="0">Row</th><td><p>a</p><p>b</p></td><td>10<sup>7</sup></td></tr><tr><td></td><td>${img("x")}<math><mi>x</mi><mo>=</mo><mn>1</mn></math></td></tr></tbody></table><p>Two.</p>`);
  assert.deepEqual(blocks.flat().map(({ text }) => text), ["One.", "Two."]);
  assert.deepEqual(illustrations.between.map(({ before, shown }) => [before, named(shown)]), [[1, "table"], [1, "image x"]]);
  assert.deepEqual(illustrations.between[0]!.shown, {
    type: "table",
    caption: { text: "Sizes of H2O", scripts: [{ from: 10, to: 11, type: "sub" }] },
    rows: [
      { cells: [{ text: "Head", header: true, columns: 2 }, { text: "C", header: true }] },
      { cells: [{ text: "Row", header: true, rows: 2 }, { text: "a b" }, { text: "107", scripts: [{ from: 2, to: 3, type: "sup" }] }] },
      { cells: [{ text: "" }, { text: "x = 1" }] },
    ],
  });
});

test("a table that only places text is read, and one inside a cell is part of it", async () => {
  assert.deepEqual(layoutOf(await sectionOf(`<table><tr><td>${img("a")}</td></tr><tr><td>One.</td></tr></table>`)), ["[image a]", "One."]);
  const { illustrations } = await sectionOf("<p>One.</p><table><tr><td>A</td><td><table><tr><td>b</td><td>c</td></tr></table></td></tr></table>");
  assert.deepEqual(illustrations.between.map(({ shown }) => shown.type === "table" && shown.rows), [[{ cells: [{ text: "A" }, { text: "b c" }] }]]);
});

test("says which pieces of a sentence are raised or lowered", async () => {
  const scripts = async (body: string) => {
    const { blocks, illustrations } = await sectionOf(body);
    return blocks.flat().map(({ at, text }) => [text, (illustrations.inside.get(at)?.scripts ?? []).map(({ from, to, type }) => `${type} ${[...text].slice(from, to).join("")}`)]);
  };
  assert.deepEqual(await scripts("<p>It is 2<sup>10</sup>. 😀 x<sub> i </sub>x<sup><i>a</i><sub>b</sub></sup> ends.</p>"), [
    ["It is 210.", ["sup 10"]],
    ["😀 x i xab ends.", ["sub i", "sup ab"]],
  ]);
  // The mark of a footnote is not read, so there is nothing to raise.
  assert.deepEqual(await scripts('<p>One<sup><a epub:type="noteref" href="#n">1</a></sup>.</p><aside epub:type="footnote" id="n">Note</aside>'), [["One.", []]]);
  assert.deepEqual(await scripts("<p>A<sup>b. C</sup>d.</p>"), [["Ab.", ["sup b."]], ["Cd.", ["sup C"]]]);
});

test("what is shown changes nothing of what is read", async () => {
  const pages = (shown: (html: string) => string) => ({
    "0.xhtml": shown(img("cover")),
    "1.xhtml": `${shown(img("a"))}<h1 id="one">One</h1>${shown(img("b"))}<p>Alice ${shown(img("x"))} sat ${shown(img("y"))}down. She slept.${shown(img("z"))}</p><p>${shown(img("c"))}</p>`,
    "2.xhtml": shown(`<figure>${img("d")}</figure>`),
    "3.xhtml": `<div>${shown(img("e"))}</div><h1>Two</h1><p>She ${shown(`<svg><path/></svg>`)}woke.</p>${shown(img("f"))}`,
  });
  const contents = '<li><a href="1.xhtml#one">One</a></li><li><a href="3.xhtml">Two</a></li>';
  const [plain, shown] = await Promise.all([bookOf({ pages: pages(() => ""), contents }), bookOf({ pages: pages((html) => html), contents })]);
  const keyOf = chapterKeys({ voice: "rupert", decoder: "small", model: { id: "1" }, transcriber: { id: "2" }, aligner: { id: "3" }, names: new Set() } as unknown as Parameters<typeof chapterKeys>[0]);
  const read = ({ title, start, end, words, blocks }: Section) => ({ title, start, end, words, blocks });
  assert.equal(shown.fingerprint, plain.fingerprint);
  // A page with nothing but an image is a section of its own, as before.
  assert.equal(shown.sections[0]!.title, "Cover");
  assert.deepEqual(shown.sections.slice(1).map(read), plain.sections.map(read));
  assert.deepEqual(shown.sections.slice(1).map((section) => keyOf(section)), plain.sections.map((section) => keyOf(section)));
  assert.deepEqual(shown.sections.slice(1).map(layoutOf), [
    ["[image a]", "One", "[image b]", "Alice [formula x]sat [formula y]down. / She slept.[formula z]", "[image c]", "[image d]"],
    ["[image e]", "Two", "She [formula undefined]woke.", "[image f]"],
  ]);
});

const BOOK: EpubOptions = {
  pages: {
    "1.xhtml": `<h1>One</h1><p>Let ${img("inline", 'alt="x"')} be 2<sup>3</sup>. Then ${img("inline")} ends.</p><div class="equation">${img("wide")}</div><figure>${img("drawing")}<figcaption>A hat</figcaption></figure>`,
    "2.xhtml": `<h1>Two</h1><p>Here.</p>${img("photo")}${img("photo")}<table><tr><td>a</td><td>b</td></tr></table>`,
  },
  files: art,
};

test("a package has its images, each once in its chapter, with their size", async () => {
  const { code, err, files, chapters, index } = await packaged(BOOK);
  assert.equal(err, "");
  assert.equal(code, 0);
  const [one, two] = index.contents.map(({ start }) => start);
  const em = { pixelsPerEm: 50 }; // 60 pixels are 1.2 em
  const inline = { image: `images/${one}-1.png`, width: 50, height: 30, formula: true, drawing: true, ...em };
  const sentences = chapters[0]!.blocks[1]!.sentences;
  assert.deepEqual(sentences.map(({ text, images, scripts }) => ({ text, images, scripts })), [
    { text: "Let be 23.", images: [{ offset: 4, ...inline, description: "x" }], scripts: [{ from: 8, to: 9, type: "sup" }] },
    { text: "Then ends.", images: [{ offset: 5, ...inline, description: "formula one" }], scripts: undefined },
  ]);
  assert.deepEqual(chapters[0]!.blocks.slice(2), [
    { type: "image", image: `images/${one}-2.png`, width: 240, height: 48, formula: true, drawing: true, ...em, description: "formula three" },
    { type: "image", image: `images/${one}-3.png`, width: 200, height: 100, drawing: true, caption: "A hat" },
  ]);
  assert.deepEqual(chapters[1]!.blocks.slice(2), [
    ...[1, 2].map(() => ({ type: "image", image: `images/${two}-1.png`, width: 64, height: 48 })),
    { type: "table", rows: [{ cells: [{ text: "a" }, { text: "b" }] }] },
  ]);
  assert.deepEqual(files.get(`images/${two}-1.png`), PHOTO);
});

test("an image that comes out the same as a formula and as an image is there once", async () => {
  const { files, chapters } = await packaged({ pages: { "1.xhtml": `<p>Let ${img("drawing")} be.</p>${img("drawing")}<figure><math><mi>x</mi></math><figcaption>Why</figcaption></figure>` }, files: art });
  assert.deepEqual([...files.keys()].filter((name) => name.startsWith("images/")), ["images/0-1.png"]);
  assert.deepEqual(chapters[0]!.blocks.at(-1), { type: "formula", text: "x", caption: "Why" });
});

test("images are prepared once, and added without narrating again", async () => {
  const { data, again } = await packaged(BOOK);
  const [folder] = await readdir(join(data, "books"));
  const book = join(data, "books", folder!);
  const kept = () => readdir(join(book, "images"));
  const before = (await kept()).sort();
  assert.equal(before.length, 2 * 4);
  // Only an ffmpeg that can write sound: it reads no image.
  const tools = await tempFolder();
  await writeFile(join(tools, "ffmpeg"), `#!/bin/sh\ncase "$*" in *image2pipe*) exit 1;; esac\nexec /usr/bin/env -i PATH='${process.env.PATH}' ffmpeg "$@"\n`, { mode: 0o755 });
  const second = await again({ env: { PATH: `${tools}:${process.env.PATH}` } });
  assert.doesNotMatch(second.out, /not in the package/);
  assert.match(second.out, /2 of them were already narrated/);
  assert.deepEqual((await kept()).sort(), before);
  // One that was lost is prepared again.
  await rm(join(book, "images", before.find((name) => name.endsWith(".png"))!));
  assert.equal([...(await again()).files.keys()].filter((name) => name.startsWith("images/")).length, 4);
  // What the Book is known by has none of this.
  assert.doesNotMatch(await readFile(join(book, "book.json"), "utf8"), /art\/|illustrations/);
});

test("an image that cannot be shown is left out with its caption, and said", async () => {
  const broken = `<figure>${img("missing")}<figcaption>Gone</figcaption></figure><p>So ${img("text")} it ${img("huge")} is.</p><svg><path/></svg><img src="https://example.com/a.png"/><img src="data:image/png;base64,${"A".repeat(900)}"/><math><mtable/></math><p>${img("fine")}</p>`;
  const huge = Buffer.from(png(1, 1, () => BLACK));
  huge.writeUInt32BE(30_000, 16);
  const { code, out, chapters, files } = await packaged({ pages: { "1.xhtml": `<h1>One</h1>${broken}` }, files: images({ "text.png": "not an image", "huge.png": huge, "fine.png": PHOTO }) });
  assert.equal(code, 0);
  assert.deepEqual(chapters[0]!.blocks.map(({ type }) => type), ["text", "text", "image"]);
  assert.equal(chapters[0]!.blocks[1]!.sentences[0]!.images, undefined);
  assert.doesNotMatch(JSON.stringify(chapters), /Gone/);
  assert.equal([...files.keys()].filter((name) => name.startsWith("images/")).length, 1);
  const said = out.slice(out.indexOf("7 things that the book shows are not in the package:\n")).split("\n").slice(1, 8);
  assert.deepEqual(said.map((line) => line.replace(/A{9,}…?/, "…")), [
    "  Chapter 1  OEBPS/art/missing.png: it is not in the file",
    "  Chapter 1  OEBPS/art/text.png: it is not a JPEG, PNG, GIF or WebP",
    "  Chapter 1  OEBPS/art/huge.png: it is too large, 30000 by 1 pixels",
    "  Chapter 1  a drawing: it is not an image in a file, or is an SVG drawing",
    "  Chapter 1  https://example.com/a.png: it is not in the file",
    "  Chapter 1  data:image/png;base64,…: it is not in the file",
    "  Chapter 1  a formula written as text: it has mtable",
  ]);
});

test("an SVG file is shown only when all it has is an image of the book", async () => {
  const { out, chapters } = await packaged({
    pages: { "1.xhtml": '<p>One.</p><img src="art/wrap.svg"/><img src="art/drawn.svg"/><img src="art/out.svg"/>' },
    files: images({ "wrap.svg": '<svg xmlns="http://www.w3.org/2000/svg"><image href="../art/photo.png"/></svg>', "drawn.svg": "<svg><path/></svg>", "out.svg": '<svg><image href="file:///etc/passwd"/></svg>', "photo.png": PHOTO }),
  });
  assert.equal(chapters[0]!.blocks.filter(({ type }) => type === "image").length, 1);
  assert.match(out, /drawn\.svg: it is an SVG drawing\n.*out\.svg: it is an SVG drawing\n/);
});

test("a page that is an image is shown where it comes", async () => {
  const opf = '<package><metadata><language>en</language></metadata><manifest><item id="nav" href="nav.xhtml" properties="nav"/><item id="a" href="1.xhtml"/><item id="b" href="art/photo.png" media-type="image/png"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>';
  const { chapters } = await packaged({ pages: { "1.xhtml": "<p>One.</p>" }, contents: '<li><a href="1.xhtml">One</a></li>', files: { "OEBPS/book.opf": opf, ...art } });
  assert.deepEqual(chapters[0]!.blocks.map(({ type }) => type), ["text", "image"]);
});

test("without images inside sentences, the size of the text comes from how wide formulas are", async () => {
  const sizes = async (width: number) => {
    const formula = inked(width, 60, { left: 5, top: 20, width: 20, height: 10 }, BLACK, CLEAR);
    const { chapters } = await packaged({ pages: { "1.xhtml": `<p>One.</p><div class="equation">${img("a")}</div>${img("photo")}` }, files: { ...art, ...images({ "a.png": formula }) } });
    return (chapters[0]!.blocks.slice(1) as unknown as ImageInFile[]).map(({ pixelsPerEm }) => pixelsPerEm);
  };
  assert.deepEqual(await sizes(1_200), [50, undefined]);
  assert.deepEqual(await sizes(120), [16, undefined]);
});

test("a few pictures beside text do not decide the size of many formulas", async () => {
  const sizes = async (formulas: number, logo: number) => {
    const files = images({ "wide.png": inked(1_200, 60, { left: 5, top: 20, width: 20, height: 10 }, BLACK, CLEAR), "logo.png": inked(300, logo, { left: 0, top: 0, width: 300, height: logo }, BLACK, CLEAR) });
    const { chapters } = await packaged({ pages: { "1.xhtml": `<p>Published by ${img("logo")} Press.</p>${`<div class="equation">${img("wide")}</div>`.repeat(formulas)}` }, files });
    return chapters[0]!.blocks[1]!.pixelsPerEm;
  };
  assert.equal(await sizes(3, 300), 50);
  // Too small is as wrong as too large.
  assert.equal(await sizes(3, 24), 50);
  // When they are about the same, the height says it better.
  assert.equal(await sizes(3, 90), 75);
  // As many pictures as formulas may well be formulas.
  assert.equal(await sizes(1, 300), 250);
});

test("an image that ffmpeg was stopped with is something left to do", async () => {
  const tools = await tempFolder();
  // It dies with any image larger than the small ones it is tried with.
  await writeFile(join(tools, "ffmpeg"), `#!/bin/sh\nPATH='${process.env.PATH}'\ncase "$*" in *image2pipe*) f=$(mktemp '${tools}/XXXXXX'); cat > "$f"; [ $(wc -c < "$f") -gt 2000 ] && kill -9 $$; exec ffmpeg "$@" < "$f";; esac\nexec ffmpeg "$@"\n`, { mode: 0o755 });
  const first = await packaged({ pages: { "1.xhtml": `<p>One.</p>${img("photo")}` }, files: images({ "photo.png": photo(200, 100) }) }, {});
  const kept = join(first.data, "books", (await readdir(join(first.data, "books")))[0]!, "images");
  await rm(kept, { recursive: true });
  const cut = await first.again({ env: { PATH: withClaude(`${tools}:${process.env.PATH}`) } });
  assert.equal(cut.code, 1);
  assert.match(cut.out, /photo\.png: ffmpeg was stopped by something else \(SIGKILL\)\n/);
  assert.match(cut.out, /To do what is left, run:\n {2}awen generate /);
  assert.equal(cut.chapters[0]!.blocks.length, 1);
  const whole = await first.again();
  assert.deepEqual([whole.code, whole.chapters[0]!.blocks.length], [0, 2]);
});

test("does not start when ffmpeg cannot prepare the images that are left", async () => {
  const tools = await tempFolder();
  await writeFile(join(tools, "ffmpeg"), `#!/bin/sh\ncase "$*" in *image2pipe*) echo 'Unknown decoder' >&2; exit 1;; esac\nPATH='${process.env.PATH}' exec ffmpeg "$@"\n`, { mode: 0o755 });
  const file = await save(epub(BOOK));
  const { data } = await run(["inspect", file], { keys: ["\r"] });
  await installVoice(data);
  await run(["narrator", file, "--choose", "savannah"], { data });
  const result = await run(["generate", file, "--translate-to", "es", "--chapters", "all", "--output", join(await tempFolder(), "out.awen")], { data, env: { PATH: withClaude(`${tools}:${process.env.PATH}`) } });
  assert.deepEqual([result.code, result.err], [1, "The images cannot be prepared: ffmpeg cannot read JPG: Unknown decoder\n"]);
});

test("knows the room that images take before preparing them", async () => {
  const book = await bookOf({ pages: { "1.xhtml": `<h1>One</h1>${img("a")}${img("a")}${img("b")}${img("gone")}`, "2.xhtml": `<h1>Two</h1>${img("a")}<p>As ${img("a")}.</p>` } });
  const expect = (kept: boolean) =>
    expectImages({
      book,
      chapters: book.sections,
      image: async (source) => {
        if (source.includes("gone")) throw new UnusableImage("it is not in the file");
        return { data: Buffer.alloc(source.endsWith("/a.png") ? 10 : 100), type: source.endsWith("/a.png") ? "png" : "gif" };
      },
      progress: { loadImage: async () => (kept ? { bytes: 7 } : undefined) } as unknown as Progress,
    });
  // In the second chapter the same file is there as a formula too, and is prepared apart.
  assert.deepEqual(await expect(false), { types: new Set(["png", "gif"]), room: { toKeep: 120, inPackage: 130 } });
  assert.deepEqual(await expect(true), { types: new Set(), room: { toKeep: 0, inPackage: 28 } });
});

test("what the EPUB says of a formula is not printed whole", async () => {
  const { out } = await packaged({ pages: { "1.xhtml": `<p>One.</p><math><m${"x".repeat(9_000)}/></math>` } });
  assert.match(out, /a formula written as text: it has mx{100,200}…\n/);
});

test("every kind of image goes in with its own name", async () => {
  const { files } = await packaged({ pages: { "1.xhtml": `<p>One.</p>${Object.keys(FORMATS).map((type) => `<img src="art/${type}"/>`).join("")}` }, files: images(FORMATS) });
  // With that much color none of them is taken for a drawing, so they stay as they were.
  assert.deepEqual([...files.keys()].filter((name) => name.startsWith("images/")), Object.keys(FORMATS).map((type, i) => `images/0-${i + 1}.${type}`));
});

test("the list of sections counts formulas that are images", async () => {
  const result = await inspect({ pages: { "1.xhtml": `<p>One ${img("x")}.</p><div class="equation">${img("y")}</div>${img("z")}` } });
  assert.match(result.out, /1 image, 2 formulas/);
  assert.equal((await savedBook(result.data)).sections.length, 1);
});

test("a package stops taking images at 500 MB, and counts each file once for each chapter", async () => {
  const book = await bookOf({ pages: { "1.xhtml": `<h1>One</h1>${img("a")}${img("a")}${img("b")}`, "2.xhtml": `<h1>Two</h1>${img("a")}${img("c")}` } });
  const progress = { loadImage: async (_: string, hash: string) => ({ width: 1, height: 1, drawing: false, scale: 1, type: "jpg", bytes: 200_000_000, hash, read: async () => PHOTO }) } as unknown as Progress;
  const image = async (source: string) => ({ data: Buffer.from(source), type: "png" }) as const;
  const { bytes, leftOut, of } = await illustrating({ book, chapters: book.sections, image, prepare: () => assert.fail("they were prepared before"), progress });
  assert.equal(bytes, 400_000_000);
  assert.deepEqual(leftOut.map(({ chapter, what }) => [chapter.title, what]), [["Two", "OEBPS/art/a.png"], ["Two", "OEBPS/art/c.png"]]);
  assert.deepEqual(book.sections.map((section) => of(section)!.files.map(({ path }) => path)), [["images/0-1.jpg", "images/0-2.jpg"], []]);
});
