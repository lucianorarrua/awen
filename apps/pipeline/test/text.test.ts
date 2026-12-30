import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { inspect, rows, savedBook } from "./run.ts";

type Case = { name: string; blocks: { text: string; silent?: boolean }[][]; canonical: string; fingerprint: string; sentences: { at: number; text: string }[] };
type SharedPage = { html?: string; hex?: string; image?: boolean; linear?: boolean };
type PageCase = { name: string; pages: SharedPage[]; spine?: number[]; canonical: string; fingerprint: string };
const shared: { cases: Case[]; pages: PageCase[] } = JSON.parse(await readFile(new URL("../../../docs/spec/cases/book-text.json", import.meta.url), "utf8"));

const hash = (canonical: string): string => `1-${createHash("sha256").update(canonical, "utf8").digest("hex")}`;

for (const { name, blocks, canonical, fingerprint, sentences } of shared.cases) {
  test(`shared case: ${name}`, async () => {
    const paragraphs = blocks.map((block) => `<p>${block.map((run) => (run.silent ? `<span epub:type="pagebreak">${run.text}</span>` : run.text)).join("")}</p>`);
    const book = await savedBook((await inspect({ pages: { "1.xhtml": paragraphs.join("") } })).data);
    assert.equal(hash(canonical), fingerprint);
    assert.equal(book.fingerprint, fingerprint);
    assert.deepEqual(book.sections.flatMap((section) => section.sentences), sentences);
  });
}

for (const { name, pages, spine, canonical, fingerprint } of shared.pages) {
  test(`shared case: ${name}`, async () => {
    const items = pages.map(({ image }, i) => `<item id="p${i}" href="${i}" media-type="${image ? "image/png" : "application/xhtml+xml"}"/>`);
    const refs = (spine ?? pages.keys().toArray()).map((i) => `<itemref idref="p${i}" linear="${pages[i]!.linear === false ? "no" : "yes"}"/>`);
    const files = pages.map(({ html, hex }, i) => [`OEBPS/${i}`, html ?? Buffer.from(hex ?? "", "hex")]);
    const opf = `<package><metadata/><manifest>${items.join("")}</manifest><spine>${refs.join("")}</spine></package>`;
    const book = await savedBook((await inspect({ pages: {}, files: { "OEBPS/book.opf": opf, ...Object.fromEntries(files) } })).data);
    assert.equal(hash(canonical), fingerprint);
    assert.equal(book.sections.at(-1)!.end, [...canonical].length);
    assert.equal(book.fingerprint, fingerprint);
  });
}

const fingerprintOf = async (...pages: string[]): Promise<string> =>
  (await savedBook((await inspect({ pages: Object.fromEntries(pages.map((body, i) => [`${i}.xhtml`, body])) })).data)).fingerprint;

test("a repackaged copy with the same text is the same Book", async () => {
  const original = await fingerprintOf("<h1>I</h1><p>Down the rabbit-hole &amp; far.</p><p>Down, down, down.</p>");
  const data = (await inspect({
    pages: { "x/part1.html": "<div class='calibre'><h2>I</h2>\n<p><i>Down</i> the rabbit-hole &#38; far.</p></div>", "x/part2.html": "<div>Down, down,&nbsp;down.</div>" },
    contents: '<li><a href="x/part1.html">Another title</a></li>',
    title: "Alice (retail)",
  })).data;
  assert.equal((await savedBook(data)).fingerprint, original);
});

test("a different text is another Book", async () => {
  const fingerprints = await Promise.all([
    fingerprintOf("<p>Down the rabbit-hole.</p>"),
    fingerprintOf("<p>Down the rabbit hole.</p>"),
    fingerprintOf("<p>down the rabbit-hole.</p>"),
    fingerprintOf("<p>Down the rabbit-hole.</p><math><mn>2</mn></math>"),
    fingerprintOf("<p>Down the rabbit-hole.</p><math><mn>3</mn></math>"),
  ]);
  assert.equal(new Set(fingerprints).size, 5);
});

test("characters that only set the direction of the text do not make another Book", async () => {
  const original = await fingerprintOf("<p>Alice sat down.</p>");
  for (const code of [0x061c, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069]) {
    assert.equal(await fingerprintOf(`<p>Alice ${String.fromCodePoint(code)}sat down.</p>`), original, `U+${code.toString(16)}`);
  }
});

test("characters that change how letters join make another Book", async () => {
  const fingerprints = await Promise.all(["", "\u200c", "\u200d"].map((joiner) => fingerprintOf(`<p>Alice s${joiner}at down.</p>`)));
  assert.equal(new Set(fingerprints).size, 3);
});

test("a section knows where it starts and ends in the text", async () => {
  const { data } = await inspect({ pages: { "1.xhtml": "<p>Down, down.</p>", "2.xhtml": "<p>Would the fall never end?</p>" } });
  assert.deepEqual((await savedBook(data)).sections.map(({ start, end }) => [start, end]), [[0, 10], [10, 31]]);
});

test("counts an accented word once however it is written", async () => {
  assert.deepEqual(rows(await inspect({ pages: { "1.xhtml": "<p>The \u00e9l\u00e8ve went, didn\u2019t he?</p><p>The e\u0301le\u0300ve went.</p>" } })).map((row) => row.slice(0, 5)), ["[x] 8"]);
});

test("leaves out what a browser would not show", async () => {
  const text = "<p>Down.</p><p>She slept.</p>";
  const noisy = '<p>Down.</p><script>var a = 1;</script><script src="a.js"/><style>p { color: red }</style><template>t</template><nav>n</nav><svg><text>s</text></svg><p>She slept.</p>';
  assert.equal(await fingerprintOf(noisy), await fingerprintOf(text));
});

test("reads a very long paragraph without slowing down", { timeout: 5_000 }, async () => {
  const lines = 10_000;
  const result = await inspect({ pages: { "1.xhtml": `<p>${"Alice was very tired, said Mr. Smith.<br/>".repeat(lines)}</p>` } });
  assert.match(result.out, /1 of 1 section, 70,000 words/);
});
