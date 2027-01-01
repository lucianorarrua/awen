import assert from "node:assert/strict";
import { test } from "node:test";
import { toBook, type Section } from "../src/book.ts";
import { epubReader } from "../src/epub/reader.ts";
import { formulaFinder, spokenForms } from "../src/formulas.ts";
import type { BookContent, FormulaDecisions } from "../src/ports.ts";
import { NOTICE } from "../src/spoken-form.ts";
import { epub } from "./make-epub.ts";
import { BLACK, CLEAR, inked, photo } from "./make-image.ts";
import { save } from "./run.ts";

const ink = (width: number) => inked(60, 40, { left: 5, top: 5, width, height: 20 }, BLACK, CLEAR);
const files = { "OEBPS/a.png": ink(10), "OEBPS/b.png": ink(20), "OEBPS/copy-of-a.png": ink(10), "OEBPS/photo.png": photo(64, 48) };

async function chapterOf(body: string): Promise<{ chapter: Section; image: BookContent["image"] }> {
  const content = await epubReader.read(await save(epub({ pages: { "1.xhtml": body }, files })));
  const { sections } = toBook(content);
  return { chapter: sections[0]!, image: content.image };
}
/** The pieces of the text of a paragraph that are formulas. */
async function pieces(paragraph: string): Promise<string[]> {
  const { chapter, image } = await chapterOf(`<p>${paragraph}</p>`);
  return (await formulaFinder(image).formulasIn(chapter)).map(({ line }) => line!.text);
}

test("a piece of a text with something raised or lowered is a formula, without the punctuation around it", async () => {
  const found: [string, string[]][] = [
    ["Here x<sup>2</sup> is small.", ["x2"]],
    ["Here (x<sup>2</sup>), “y<sub>1</sub>,” and z<sub>1</sub>.", ["(x2)", "y1", "z1"]],
    ["Here (x<sup>2</sup> is small).", ["x2"]],
    ["Take f(x<sub>1</sub>, x<sub>2</sub>), then go.", ["f(x1, x2)"]],
    ["Take g(a, [b + c]<sup>2</sup>)/h<sub>1</sub> now.", ["g(a, [b + c]2)/h1"]],
    ["It is 2<sup>k – 1</sup> then.", ["2k – 1"]],
    ["An L<sub>2</sub>-norm—x<sup>2</sup>—is it.", ["L2-norm", "x2"]],
    ["It is 10<sup>3</sup> cm<sup>2</sup>, or sin<sup>2</sup>x.", ["103", "cm2", "sin2x"]],
    ["It is 5 in<sup>2</sup>, or 5in<sup>2</sup>.", ["in2", "5in2"]],
    ["It is a + b = c.", []],
    ["Take x<sup>a</sup> and 2<sup>n</sup>.", ["xa", "2n"]],
  ];
  for (const [text, expected] of found) assert.deepEqual(await pieces(text), expected, text);
});

test("the marks of notes, ordinals and abbreviations are not formulas", async () => {
  for (const text of ["She slept.<sup>3</sup>", "The river<sup>12</sup> ran.", "The river<sup>a</sup> ran, and so<sup>[b]</sup> it was.<sup>c</sup>", "M<sup>c</sup>Gregor and C<sup>o</sup> came.", "The k<sup>th</sup> one.", "He said it<sup>*</sup> then.", "The 22<sup>nd</sup> of May.", "M<sup>rs</sup> Smith.", "Awen<sup>TM</sup> reads.", "She slept <sup>4</sup> then.", "She came in<sup>3</sup> then."]) {
    assert.deepEqual(await pieces(text), [], text);
  }
});

test("a formula is known by what it is, wherever and however often it is there", async () => {
  const { chapter, image } = await chapterOf(`
    <div class="equation"><img src="b.png"/></div>
    <p>Let <img src="a.png"/> be x<sup>2</sup>. Then</p>
    <div class="equation"><img src="copy-of-a.png"/></div>
    <img src="photo.png"/>
    <p>is <math><msup><mi>x</mi><mn>2</mn></msup></math>, or <img src="missing.png"/> and <math><mtable/></math>.</p>`);
  const found = await formulaFinder(image).formulasIn(chapter);
  assert.deepEqual(found.map(({ source, line, places }) => [source?.replace("OEBPS/", "") ?? line, places.length]), [["b.png", 1], ["a.png", 2], [{ text: "x2", scripts: [{ from: 1, to: 2, type: "sup" }] }, 2]]);

  const decisions: FormulaDecisions = {
    [found[0]!.key]: { reading: "b", say: "notice" },
    [found[1]!.key]: { reading: "a prime", say: "reading" },
    [found[2]!.key]: { reading: "x squared", say: "reading" },
  };
  const said = (decisions: FormulaDecisions) => {
    const spoken = spokenForms(chapter, found, decisions);
    return chapter.blocks.flat().map(({ at, text }) => spoken.get(at)?.text ?? text);
  };
  assert.deepEqual(said(decisions), [`${NOTICE}. Let a prime be x squared.`, "Then, a prime.", "is x squared, or and ."]);
  // What is not a formula is left as it is written.
  const none = Object.fromEntries(found.map(({ key }) => [key, { reading: "", say: "nothing" as const }]));
  assert.equal(spokenForms(chapter, found, none).size, 0);
});

test("finds the formulas of a very long text in little time", { timeout: 10_000 }, async () => {
  const text = `${"(".repeat(3000)}${"x<sup>2</sup>, (y ".repeat(20_000)}${"a<sub>1</sub>".repeat(20_000)}`;
  const { chapter, image } = await chapterOf(`<p>${text}</p>`);
  assert.ok((await formulaFinder(image).formulasIn(chapter)).length > 0);
});
