import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { differences } from "../src/comparison.ts";
import { namesIn } from "../src/spoken-words.ts";

type Cases = { same: [string, string, string[]?][]; differ: { text: string; heard: string; book?: string[]; differs: [string, string][] }[] };
const cases: Cases = JSON.parse(await readFile(new URL("../../../docs/spec/cases/heard.json", import.meta.url), "utf8"));

test("forgives what is only spelling, numbers, contractions and names", () => {
  for (const [text, heard, book = []] of cases.same) assert.deepEqual(differences(text, heard, namesIn(book)), [], `${text} / ${heard}`);
});

test("says which words were added, left out or changed", () => {
  for (const { text, heard, book = [], differs } of cases.differ) {
    assert.deepEqual(differences(text, heard, namesIn(book)).map(({ written, heard }) => [written, heard]), differs, `${text} / ${heard}`);
  }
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
