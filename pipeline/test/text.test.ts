import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { inspect, rows, savedBook } from "./run.ts";

type Case = { name: string; blocks: { text: string; silent?: boolean }[][]; fingerprint: string; sentences: { at: number; text: string }[] };
const shared: { cases: Case[] } = JSON.parse(await readFile(new URL("../../docs/spec/cases/book-text.json", import.meta.url), "utf8"));

for (const { name, blocks, fingerprint, sentences } of shared.cases) {
  test(`shared case: ${name}`, async () => {
    const paragraphs = blocks.map((block) => `<p>${block.map((run) => (run.silent ? `<span epub:type="pagebreak">${run.text}</span>` : run.text)).join("")}</p>`);
    const book = await savedBook((await inspect({ pages: { "1.xhtml": paragraphs.join("") } })).data);
    assert.equal(book.fingerprint, fingerprint);
    assert.deepEqual(book.sections.flatMap((section) => section.sentences), sentences);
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

test("a section knows where it starts and ends in the text", async () => {
  const { data } = await inspect({ pages: { "1.xhtml": "<p>Down, down.</p>", "2.xhtml": "<p>Would the fall never end?</p>" } });
  assert.deepEqual((await savedBook(data)).sections.map(({ start, end }) => [start, end]), [[0, 10], [10, 31]]);
});

test("counts an accented word once however it is written", async () => {
  assert.deepEqual(rows(await inspect({ pages: { "1.xhtml": "<p>The \u00e9l\u00e8ve went, didn\u2019t he?</p><p>The e\u0301le\u0300ve went.</p>" } })).map((row) => row.slice(0, 5)), ["[x] 8"]);
});
