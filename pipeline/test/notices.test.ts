import assert from "node:assert/strict";
import { test } from "node:test";
import { inspect, savedBook, sentences } from "./run.ts";

const only = (body: string) => ({ pages: { "1.xhtml": body } });

test("skips footnotes that the file marks as such, and warns", async () => {
  const result = await inspect({
    pages: {
      "1.xhtml": '<p>Alice sat.<a epub:type="noteref" href="notes.xhtml#n1">1</a> She slept.</p>',
      "notes.xhtml": '<section epub:type="endnotes"><h2>Notes</h2><ol><li id="n1" epub:type="endnote"><p>By the river.</p></li></ol></section>',
    },
  });
  assert.deepEqual(await sentences(result), ["Alice sat.", "She slept."]);
  assert.match(result.out, /^ {2}\[x\] +4 {2}Alice sat\..* {2}1 footnote$/m);
  assert.match(result.out, /^ {2}\[ \] +0 {2}Notes/m);
  assert.match(result.out, /1 footnote is skipped\./);
});

test("skips numbers that link to a note which links back", async () => {
  const result = await inspect(only(`
    <h2>Chapter I<a id="r0" href="#n0">[1]</a></h2>
    <p>Alice sat.<a id="r1" href="#n1"><sup>2</sup></a> She slept.<a id="r2" href="#n2">2a</a></p>
    <p><a id="n0"></a>[1] A note. <a href="#r0">back</a></p>
    <p><a id="n1"></a></p><p>2 (<a href="#r1">return</a>) Another note.</p>
    <div><a id="n2"></a><p><a href="#r2">2a</a> A third.</p><p>The end.</p></div>`));
  assert.deepEqual(await sentences(result), ["Chapter I", "Alice sat.", "She slept.", "The end."]);
  assert.match(result.out, /3 footnotes are skipped\./);
});

test("skips blocks styled as footnotes that nothing links to", async () => {
  const result = await inspect(only('<p>Alice sat.</p><p class="footnote">* By the river.</p>'));
  assert.deepEqual(await sentences(result), ["Alice sat."]);
  assert.match(result.out, /1 footnote is skipped\./);
});

test("keeps numbers and links that are not notes", async () => {
  const result = await inspect(only('<p>See chapter <a href="#c2">2</a> for x<sup>2</sup>.</p><h2 id="c2">Two</h2><p>Text.</p>'));
  assert.deepEqual(await sentences(result), ["See chapter 2 for x2.", "Two", "Text."]);
  assert.doesNotMatch(result.out, /footnote/);
});

test("a note does not move the sentences after it out of place", async () => {
  const at = async (body: string) => (await savedBook((await inspect(only(body))).data)).sections[0]!.sentences.at(-1);
  const marked = await at('<p>Alice sat.</p><p class="footnote">By the river.</p><p>She slept.</p>');
  assert.deepEqual(marked, await at("<p>Alice sat.</p><p>By the river.</p><p>She slept.</p>"));
});

test("warns about images, tables and formulas, and reads none of them", async () => {
  const result = await inspect(only(`
    <p>Alice <img src="a.png" alt="a cat"/> sat.</p><svg><text>drawn</text></svg><img role="presentation" src="b.png"/>
    <figure><img src="c.png"/><figcaption>Figure 1.</figcaption></figure>
    <table><caption>Years</caption><tr><td>1851</td><td>12</td></tr></table>
    <table><tr><td><p>She slept.</p></td></tr></table>
    <p>Then <math><mi>x</mi><annotation>x</annotation></math> and <img data-tex="y" src="d.png"/>.</p>`));
  assert.deepEqual(await sentences(result), ["Alice sat.", "She slept.", "Then and ."]);
  assert.match(result.out, /3 images, 1 table, 2 formulas$/m);
  assert.match(result.out, /3 images are not read aloud/);
  assert.match(result.out, /1 table is not read aloud/);
  assert.match(result.out, /2 formulas are not read aloud/);
});

test("says nothing about what a book does not have", async () => {
  assert.doesNotMatch((await inspect(only("<p>Alice sat.</p>"))).out, /footnote|image|table|formula/);
});
