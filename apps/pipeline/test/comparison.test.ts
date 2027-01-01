import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { differences } from "../src/comparison.ts";
import type { Range } from "../src/ports.ts";
import { namesIn } from "../src/spoken-words.ts";

type Cases = Judged & { readings: Judged };
type Judged = { same: [string, string, string[]?][]; differ: { text: string; heard: string; book?: string[]; differs: [string, string][] }[] };
const cases: Cases = JSON.parse(await readFile(new URL("../../../docs/spec/cases/heard.json", import.meta.url), "utf8"));

test("forgives what is only spelling, numbers, contractions and names", () => {
  for (const [text, heard, book = []] of cases.same) assert.deepEqual(differences(text, heard, namesIn(book)), [], `${text} / ${heard}`);
});

test("says which words were added, left out or changed", () => {
  for (const { text, heard, book = [], differs } of cases.differ) {
    assert.deepEqual(differences(text, heard, namesIn(book)).map(({ written, heard }) => [written, heard]), differs, `${text} / ${heard}`);
  }
});

/** A text without the marks around its readings, and where they are. */
function marked(text: string): { text: string; readings: Range[] } {
  const readings: Range[] = [];
  let plain = "";
  for (const piece of text.split(/(⟦[^⟧]*⟧)/)) {
    const reading = piece.startsWith("⟦") ? piece.slice(1, -1) : undefined;
    if (reading) readings.push({ from: [...plain].length, to: [...plain].length + [...reading].length });
    plain += reading ?? piece;
  }
  return { text: plain, readings };
}

test("forgives how a formula is written only inside its reading", () => {
  for (const [written, heard, book = []] of cases.readings.same) {
    const { text, readings } = marked(written);
    assert.deepEqual(differences(text, heard, namesIn(book), readings), [], `${written} / ${heard}`);
  }
  for (const { text: written, heard, book = [], differs } of cases.readings.differ) {
    const { text, readings } = marked(written);
    assert.deepEqual(differences(text, heard, namesIn(book), readings).map(({ written, heard }) => [written, heard]), differs, `${written} / ${heard}`);
  }
});

test("a reading changes nothing in how the rest of its sentence is compared", () => {
  const end = " Then x squared.";
  const all = [...cases.same, ...cases.differ.map(({ text, heard, book }) => [text, heard, book] as const)];
  for (const [text, heard, book = []] of all) {
    for (const [one, other] of [[text, heard], [heard, text]] as const) {
      const from = [...one].length + " Then ".length;
      const found = (readings?: Range[]) => differences(one + end, other + end, namesIn(book), readings).map(({ written, heard }) => `${written} ${heard}`).join(" ");
      assert.equal(found([{ from, to: from + 9 }]), found(), `${one} / ${other}`);
    }
  }
  const minus = (written: string) => differences(`It was ${written} when x squared.`, "It was -5 when x squared.", undefined, [{ from: `It was ${written} when `.length, to: `It was ${written} when x squared`.length }]);
  assert.deepEqual(minus("minus five"), []);
  assert.deepEqual(minus("five").map(({ heard }) => heard), ["-"]);
});

test("finds where a reading is after characters that are compared as several", () => {
  const text = "😀 Take 1½ ﬁne cups of x squared.";
  const from = [...text].length - "x squared.".length;
  assert.deepEqual(differences(text, "Take one and a half fine cups of x².", undefined, [{ from, to: from + 9 }]), []);
});

test("takes words that every object of the language has for what they are", () => {
  for (const word of ["constructor", "toString", "valueOf", "hasOwnProperty", "isPrototypeOf", "__proto__"]) {
    for (const said of [word, `${word}n't`, `'${word}`, `${word}'s`, `${word} 5`, `Then ${word}. Smith`]) {
      const text = `She saw the ${said} there.`;
      assert.deepEqual(differences(text, text, namesIn([text])), [], text);
      assert.equal(count("She saw the river there.", `She saw the river ${word} there.`), 1);
    }
  }
});

/** The words of a very long sentence, which repeat as little as real ones do. */
const LONG = Array.from({ length: 1000 }, (_, i) => ["the", "river", "Lindqvist", "carried", `${i}`, "boats", "it's", "neighbour"][i % 8]!);
const count = (text: string, heard: string): number => differences(text, heard).reduce((sum, { words }) => sum + words, 0);

test("compares a very long sentence in little time, and finds the one error in it", { timeout: 15_000 }, () => {
  const text = LONG.join(" ");
  const heard = LONG.map((word) => ({ Lindqvist: "Lindquist", "it's": "it is", neighbour: "neighbor" })[word] ?? word);
  assert.deepEqual(differences(text, heard.join(" ")), []);
  assert.deepEqual(differences(text, heard.with(497, "reader").join(" ")), [{ written: "river", heard: "reader", words: 1 }]);
  assert.deepEqual(differences(text, heard.toSpliced(497, 1).join(" ")), [{ written: "river", heard: "", words: 1 }]);
  const contractions = Array(125).fill("they'd it's we'll can't").join(" ").split(" ");
  assert.deepEqual(differences(contractions.join(" "), contractions.join(" ")), []);
  assert.deepEqual(differences(contractions.join(" "), contractions.with(240, "lamp").join(" ")), [{ written: "they'd", heard: "lamp", words: 1 }]);
  assert.deepEqual(differences(Array(1000).fill("very").join(" "), Array(999).fill("very").join(" ")).map(({ words }) => words), [1]);
});

test("counts the wrong words of what is wildly different or much longer, so that the best take can be told", { timeout: 15_000 }, () => {
  const text = LONG.slice(0, 600).join(" ");
  assert.equal(count(text, ""), 600);
  assert.equal(count(text, Array(600).fill("lamp").join(" ")), 600);
  assert.equal(count("She slept.", `She slept. ${Array(1500).fill("lamp").join(" ")}`), 1500);
  assert.equal(count(text, `${Array(100).fill("lamp").join(" ")} ${text}`), 100);
  // Said twice.
  assert.equal(count(text, `${text} ${text}`), 600);
});
