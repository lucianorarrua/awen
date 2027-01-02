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
  assert.match(result.out, /2 images, 1 table, 3 formulas$/m);
  assert.match(result.out, /2 images are not read aloud/);
  assert.match(result.out, /1 table is not read aloud/);
  assert.match(result.out, /3 formulas are read aloud once you check how, with awen formulas/);
});

test("a formula drawn as SVG is a formula, and a page that only has one still counts", async () => {
  const result = await inspect({
    pages: { "1.xhtml": '<p>Alice sat.</p><svg role="math"><path/></svg>', "2.xhtml": '<img role="math" src="a.png"/>' },
    contents: '<li><a href="1.xhtml">One</a></li>',
  });
  assert.match(result.out, /One .*2 formulas$/m);
  assert.doesNotMatch(result.out, /image/);
});

test("says nothing about what a book does not have", async () => {
  assert.doesNotMatch((await inspect(only("<p>Alice sat.</p>"))).out, /footnote|image|table|formula/);
});

test("a chapter is not a note, even when its number and the contents page link to each other", async () => {
  const chapter = (n: number) => `<section id="s${n}"><h2><a href="toc.xhtml#t${n}">${n}</a></h2><p>Alice sat.</p></section>`;
  const result = await inspect({
    pages: { "toc.xhtml": '<p id="t1"><a href="1.xhtml#s1">1</a></p><p id="t2"><a href="2.xhtml#d2">2</a></p>', "1.xhtml": chapter(1), "2.xhtml": '<div id="d2"><p><a href="toc.xhtml#t2">2</a></p><p>She slept.</p></div>' },
    contents: '<li><a href="1.xhtml">One</a></li><li><a href="2.xhtml#d2">Two</a></li>',
  });
  assert.deepEqual((await sentences(result)).slice(-4), ["1", "Alice sat.", "2", "She slept."]);
  assert.doesNotMatch(result.out, /footnote/);
});

test("a note that comes before the text that calls it is still the one that is skipped", async () => {
  const note = (attributes = "") => `<p id="n1"><a ${attributes} href="#r1">1</a> A note.</p><p>See<a ${attributes} id="r1" href="#n1">1</a> it.</p>`;
  for (const body of [note(), note('epub:type="noteref"')]) {
    const result = await inspect(only(body));
    assert.deepEqual(await sentences(result), ["See it."]);
    assert.match(result.out, /1 footnote is skipped\./);
  }
});

test("reads both paragraphs when it is not clear which one is the note", async () => {
  const both = await inspect(only('<p><a id="a" href="#b">1</a> Alice sat.</p><p><a id="b" href="#a">1</a> She slept.</p>'));
  assert.deepEqual(await sentences(both), ["1 Alice sat.", "1 She slept."]);
  const neither = await inspect(only('<p>Alice sat, see <a id="a" href="#b">5</a>.</p><p>She slept, see <a id="b" href="#a">1</a>.</p>'));
  assert.deepEqual(await sentences(neither), ["Alice sat, see 5.", "She slept, see 1."]);
});

test("skips a note numbered by its list, or with its number in a block of its own", async () => {
  const listed = await inspect(only('<p>Alice sat.<a id="r" href="#n">1</a></p><ol><li id="n"><p>A note. <a href="#r">\u21a9</a></p></li></ol>'));
  assert.deepEqual(await sentences(listed), ["Alice sat."]);
  const split = await inspect(only('<p>Alice sat.<a id="r" href="#n">1</a></p><div id="n"><p><a href="#r">1</a></p><p>1851 was the year.</p></div>'));
  assert.deepEqual(await sentences(split), ["Alice sat."]);
});

test("a link back from a note does not silence the paragraph it returns to", async () => {
  const result = await inspect(only('<p>Alice sat<a id="r1" epub:type="noteref" href="#n1">1</a> down.</p><aside id="n1" epub:type="footnote"><p><a epub:type="noteref" href="#r1">1</a> A note.</p></aside>'));
  assert.deepEqual(await sentences(result), ["Alice sat down."]);
  assert.match(result.out, /1 footnote is skipped\./);
});
