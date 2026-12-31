import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { differences } from "../src/comparison.ts";

const cases: { same: [string, string][]; differ: { text: string; heard: string; differs: [string, string][] }[] } = JSON.parse(await readFile(new URL("../../../docs/spec/cases/heard.json", import.meta.url), "utf8"));

test("forgives what is only spelling, numbers, contractions and names", () => {
  for (const [text, heard] of cases.same) assert.deepEqual(differences(text, heard), [], `${text} / ${heard}`);
});

test("says which words were added, left out or changed", () => {
  for (const { text, heard, differs } of cases.differ) {
    assert.deepEqual(differences(text, heard).map(({ written, heard }) => [written, heard]), differs, `${text} / ${heard}`);
  }
});
