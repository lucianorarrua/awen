import assert from "node:assert/strict";
import { test } from "node:test";
import { wordsIn } from "../src/book.ts";
import { NOTICE, spokenForm, type Said } from "../src/spoken-form.ts";

const cut = (text: string, { from, to }: { from: number; to: number }) => [...text].slice(from, to).join("");
/** What to say in place of the only time that a piece is in a text. */
const instead = (text: string, piece: string, say: string): Said => {
  const from = [...text.slice(0, text.indexOf(piece))].length;
  return { from, to: from + [...piece].length, say };
};
const at = (offset: number, say: string): Said => ({ from: offset, to: offset, say });

test("a reading goes in the place of its formula, or where its image is", () => {
  const text = "If x2 is small, then so is y2.";
  const spoken = spokenForm(text, { inside: [instead(text, "x2", "x squared"), instead(text, "y2", "y squared")] });
  assert.equal(spoken.text, "If x squared is small, then so is y squared.");
  assert.deepEqual(spoken.readings.map((range) => cut(spoken.text, range)), ["x squared", "y squared"]);

  const says = (text: string, offset: number) => spokenForm(text, { inside: [at(offset, "x squared")] }).text;
  assert.equal(says("If the pool is feet wide, she swims.", 15), "If the pool is x squared feet wide, she swims.");
  assert.equal(says("The pool is .", 12), "The pool is x squared.");
  assert.equal(says("is the area.", 0), "x squared is the area.");
  assert.equal(says("The area is", 11), "The area is x squared");
  // Two images at one place.
  assert.equal(spokenForm("Let be.", { inside: [at(4, "a"), at(4, "b")] }).text, "Let a, b be.");
});

test("a formula between paragraphs is said after the sentence before it, or before the first one", () => {
  const after = (text: string, ...says: string[]) => spokenForm(text, { after: says }).text;
  assert.equal(after("Then we get", "x equals one"), "Then we get, x equals one.");
  assert.equal(after("We are done.", "x equals one", "y equals two"), "We are done. x equals one, y equals two.");
  assert.equal(after("She said “so:”", "x equals one"), "She said “so:” x equals one.");
  assert.equal(spokenForm("It is so.", { before: ["x equals one", "y equals two"] }).text, "x equals one, y equals two. It is so.");
});

test("notices in a row are said once", () => {
  assert.equal(spokenForm("Then we get", { after: [NOTICE, NOTICE, "x equals one", NOTICE] }).text, `Then we get, ${NOTICE}, x equals one, ${NOTICE}.`);
  const text = "Here x2, y2.";
  const spoken = spokenForm(text, { inside: [instead(text, "x2", NOTICE), instead(text, "y2", NOTICE)], after: [NOTICE] });
  assert.equal(spoken.text, `Here ${NOTICE}.`);
  assert.deepEqual(spoken.placesOf(spoken.words.map((_, i) => ({ from: i, to: i + 1 }))), [{ from: 0, to: 1 }, { from: 1, to: 6 }, undefined]);
});

test("each written word keeps its place, and the first of a formula takes all of its reading", () => {
  const text = "😀 So f(x1, x2) is one.";
  const spoken = spokenForm(text, { inside: [instead(text, "f(x1, x2)", "f of x one and x two"), at(18, "n")], before: ["a"], after: ["b"] });
  assert.equal(spoken.text, "a. 😀 So f of x one and x two is n one. b.");
  const places = spoken.placesOf(spoken.words.map((_, i) => ({ from: 10 * i, to: 10 * i + 9 })));
  assert.deepEqual(wordsIn(text).map((word, i) => [cut(text, word), places[i]]), [
    ["So", { from: 10, to: 19 }],
    ["f", { from: 20, to: 89 }],
    ["x1", undefined],
    ["x2", undefined],
    ["is", { from: 90, to: 99 }],
    ["one", { from: 110, to: 119 }],
  ]);
  // What the aligner did not find at either end of a reading does not make up a time.
  const some = spoken.placesOf(spoken.words.map((_, i) => ([2, 8].includes(i) ? undefined : { from: 10 * i, to: 10 * i + 9 })));
  assert.deepEqual(some[1], { from: 30, to: 79 });
  assert.deepEqual(spoken.placesOf(spoken.words.map(() => undefined)), Array(6).fill(undefined));
});

test("an image in the middle of a word is said after it, and one inside a formula after that", () => {
  assert.equal(spokenForm("An n-dimensional space.", { inside: [at(5, "x")] }).text, "An n-dimensional x space.");
  const text = "Take x2 now.";
  assert.equal(spokenForm(text, { inside: [instead(text, "x2", "x squared"), at(6, "y")] }).text, "Take x squared, y now.");
  // Something that touches the word after it.
  const joined = spokenForm("An -dimensional space.", { inside: [at(3, "n")] });
  assert.equal(joined.text, "An n-dimensional space.");
  assert.deepEqual(joined.placesOf([1, 2, 3].map((from) => ({ from, to: from + 1 }))), [{ from: 1, to: 2 }, { from: 2, to: 3 }, { from: 3, to: 4 }]);
});

test("a very long sentence has a spoken form too", () => {
  const spoken = spokenForm("word ".repeat(200_000), { after: ["x"] });
  assert.equal(spoken.words.length, 200_001);
});

test("a sentence where nothing is said otherwise is as it is written", () => {
  const spoken = spokenForm("Alice sat.", {});
  assert.equal(spoken.text, "Alice sat.");
  assert.deepEqual(spoken.words, wordsIn("Alice sat."));
  assert.deepEqual(spoken.readings, []);
});

test("what comes after notices that became one is not joined to them", () => {
  const both = (text: string, a: number, b: number, before: string[] = []) => spokenForm(text, { before, inside: [at(a, NOTICE), at(b, NOTICE)] }).text;
  assert.equal(both("Take , and go.", 5, 7), `Take ${NOTICE} and go.`);
  assert.equal(both("= and go.", 0, 2), `${NOTICE} and go.`);
  assert.equal(spokenForm("is small.", { before: [NOTICE], inside: [at(0, NOTICE)] }).text, `${NOTICE} is small.`);
  // A bracket is not left without its pair.
  assert.equal(both("A () goes", 2, 3), `A ${NOTICE} (${NOTICE}) goes`);
});
