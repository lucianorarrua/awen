import assert from "node:assert/strict";
import { test } from "node:test";
import { toBook } from "../src/book.ts";
import { epubReader } from "../src/epub/reader.ts";
import type { Illustration } from "../src/ports.ts";
import { epub } from "./make-epub.ts";
import { save } from "./run.ts";

/** What is shown of a page, in order. */
async function shownIn(body: string): Promise<Illustration[]> {
  const { sections } = toBook(await epubReader.read(await save(epub({ pages: { "1.xhtml": body } }))));
  const [{ illustrations: { inside, between } }] = sections as [(typeof sections)[0]];
  return [...inside.values().flatMap(({ shown }) => shown.map((one) => one.shown)), ...between.map(({ shown }) => shown)];
}

/** A formula as it is written, with `^{…}` and `_{…}` around what is raised and lowered, or why it is not. */
async function written(math: string): Promise<string> {
  const [formula, ...others] = await shownIn(`<p>One.</p><p><math>${math}</math></p>`);
  assert.ok(formula?.type === "formula" && !others.length);
  if (!formula.line) return `(${formula.unsupported})`;
  const { text, scripts = [] } = formula.line;
  return scripts.reduceRight((all, { from, to, type }) => [...all.slice(0, from), type === "sup" ? "^{" : "_{", ...all.slice(from, to), "}", ...all.slice(to)], [...text]).join("");
}

const [a, b, x, n, one, two] = ["a", "b", "x", "n"].map((name) => `<mi>${name}</mi>`).concat(["1", "2"].map((number) => `<mn>${number}</mn>`)) as [string, string, string, string, string, string];
const o = (sign: string) => `<mo>${sign}</mo>`;
const el = (name: string, ...inside: string[]) => `<m${name}>${inside.join("")}</m${name}>`;

const CASES: [what: string, math: string, line: string][] = [
  ["identifiers, numbers and signs", `${two}${x}${o("=")}${a}${o("+")}${one}`, "2x = a + 1"],
  ["a sign that belongs to what follows", `${x}${o("=")}${o("−")}${one}`, "x = −1"],
  ["a sign in front of brackets", `${o("(")}${o("−")}${x}${o(")")}${o("−")}${one}`, "(−x) − 1"],
  ["a name of several letters", `<mi>sin</mi>${o("&#x2061;")}${x}`, "sin x"],
  ["a function with brackets", `<mi>f</mi>${o("&#x2061;")}${o("(")}${x}${o(",")}${a}${o(")")}`, "f(x, a)"],
  ["a product that is not written", `${a}${o("&#x2062;")}${b}`, "ab"],
  ["words", `${x}<mtext> if </mtext>${a}`, "x if a"],
  ["an index", el("sub", x, `<mrow>${n}${o("−")}${one}</mrow>`), "x_{n−1}"],
  ["a power", `${el("sup", x, two)}${o("+")}${one}`, "x^{2} + 1"],
  ["an index and a power", el("subsup", x, a, two), "x_{a}^{2}"],
  ["a power of a sum", el("sup", el("row", a, o("+"), b), two), "(a + b)^{2}"],
  ["a power of what has brackets", el("sup", el("row", o("("), a, o("+"), b, o(")")), two), "(a + b)^{2}"],
  ["a power of two things in brackets", el("sup", el("row", o("("), a, o(")"), o("("), b, o(")")), two), "((a)(b))^{2}"],
  ["a fraction", el("frac", a, b), "a/b"],
  ["a fraction of sums", `${x}${o("=")}${el("frac", el("row", a, o("+"), one), el("row", two, b))}`, "x = (a + 1)/(2b)"],
  ["a fraction that multiplies", `${el("frac", one, two)}${x}`, "(1/2)x"],
  ["a fraction of fractions", el("frac", el("frac", a, b), two), "(a/b)/2"],
  ["a fraction of words with a sign", el("frac", "<mtext>signal + noise</mtext>", "<mtext>noise</mtext>"), "(signal + noise)/noise"],
  ["a power of words with a sign", el("sup", "<mtext>a + b</mtext>", two), "(a + b)^{2}"],
  ["a root of words with a sign", el("sqrt", "<mtext>a + b</mtext>"), "√(a + b)"],
  ["a fraction of numbers that are text", el("frac", "<mtext>1.5</mtext>", "<mtext>2</mtext>"), "1.5/2"],
  ["a power that is a fraction", el("sup", x, el("frac", one, two)), "x^{1/2}"],
  ["a root", el("sqrt", x, o("+"), one), "√(x + 1)"],
  ["a root of one thing", el("sqrt", x), "√x"],
  ["a root with its index", el("root", x, `<mn>3</mn>`), "^{3}√x"],
  ["what programs add", `<semantics><mrow>${x}</mrow><annotation encoding="tex">\\x</annotation></semantics>`, "x"],
  ["two things apart", `${x}${o("=")}${one}<mspace width="2em"/>${a}${o("=")}${two}`, "x = 1 a = 2"],
  ["two things apart by text", `${x}${o("=")}${one}<mtext>&#xa0;&#xa0;</mtext>${a}${o("=")}${two}`, "x = 1 a = 2"],
  ["a number that multiplies a power of another", `${two}${o("&#x2062;")}${el("sup", "<mn>10</mn>", two)}`, "2 10^{2}"],
  ["a number that multiplies a root with an index", `${two}${el("root", x, one)}`, "2 ^{1}√x"],
  ["a power of a power", el("sup", el("sup", x, two), one), "(x^{2})^{1}"],
  ["a power of a root", el("sup", el("sqrt", x), two), "(√x)^{2}"],
  ["a root that multiplies", `${el("sqrt", x)}${a}`, "√x a"],
  ["a mixed number", `${two}${o("&#x2064;")}${el("frac", one, two)}`, "2 + 1/2"],
  ["a sign that is a word", `${x}${o("and")}${a}`, "x and a"],
  ["a fraction with a thin line", `<mfrac linethickness="0.5px">${n}${two}</mfrac>`, "n/2"],
  ["a matrix", "<mtable><mtr><mtd/></mtr></mtable>", "(it has mtable)"],
  ["limits above and below", el("underover", o("∑"), a, b), "(it has munderover)"],
  ["a script inside another", el("sup", x, el("sup", a, two)), "(it has a script inside another)"],
  ["a fraction with no line", `<mfrac linethickness="0">${n}${two}</mfrac>`, "(it has a fraction with no line)"],
  ["a part that is missing", el("sup", x), "(its msup does not have 2 parts)"],
  ["a base that is empty", el("sup", "<mrow/>", two), "(a part of it is empty)"],
  ["nothing", "", "(it is empty)"],
];
for (const [what, math, line] of CASES) test(`writes a formula in one line: ${what}`, async () => assert.equal(await written(math), line));

test("a formula goes inside its sentence, and its characters are still not read", async () => {
  const { sections } = toBook(await epubReader.read(await save(epub({ pages: { "1.xhtml": `<p>Let <m:math>${el("sup", x, two)}</m:math> be.</p>` } }))));
  assert.deepEqual(sections[0]!.blocks, [[{ at: 0, text: "Let be." }]]);
  assert.deepEqual(sections[0]!.illustrations.inside.get(0), { shown: [{ offset: 4, shown: { type: "formula", line: { text: "x2", scripts: [{ from: 1, to: 2, type: "sup" }] } } }] });
});

test("a formula with an image is shown as that image", async () => {
  assert.deepEqual(await shownIn(`<p>Let <math altimg="art/a.png" alttext="x squared"><mtable/></math> be.</p>`), [{ type: "image", source: "OEBPS/art/a.png", formula: true, description: "x squared" }]);
});

test("one in a caption that cannot be written is said, and the rest of the caption stays", async () => {
  const shown = await shownIn(`<p>One.</p><figure><img src="a.png"/><figcaption>Of <math><mtable/></math> and <math>${x}</math></figcaption></figure>`);
  assert.deepEqual(shown, [
    { type: "image", source: "OEBPS/a.png", formula: false, caption: { text: "Of and x" } },
    { type: "formula", unsupported: "it has mtable" },
  ]);
});

test("reads a page full of formulas, scripts and figures without slowing down", { timeout: 10_000 }, async () => {
  const many = (html: string) => html.repeat(20_000);
  const shown = await shownIn(`<p>${many(`A<sup>b</sup> <math>${x}</math> <img src="a.png"/> `)}</p><figure>${many('<img src="a.png"/>')}</figure><table>${many("<tr><td>a</td><td>b</td></tr>")}</table>`);
  assert.equal(shown.length, 60_001);
  assert.equal((await shownIn(`<p>One.</p><figure><img src="a.png"/>${many("<figcaption>a</figcaption>")}</figure>`)).length, 1);
  assert.equal((await shownIn(`<p>One.</p><div class="${"a ".repeat(200_000)}">${many('<img src="a.png"/>')}</div>`)).length, 20_000);
  assert.equal((await shownIn(`<p>One.</p>${"<math>".repeat(400)}${many(x)}${"</math>".repeat(400)}`)).length, 1);
  const nested = 400;
  assert.equal((await shownIn(`<p>One.</p>${"<figure><img src='a.png'/>".repeat(nested)}${"<figcaption>a</figcaption></figure>".repeat(nested)}`)).length, nested);
});
