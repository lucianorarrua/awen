import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { listen, openPackage, problems } from "./packages.ts";
import { tempFolder } from "./run.ts";
import { makeSample, SAMPLE } from "./sample.ts";

test("the shared sample is what the pipeline writes today", async () => {
  const path = join(await tempFolder(), "sample.awen");
  await makeSample(path);
  const [today, shared] = [await openPackage(path), await openPackage(fileURLToPath(SAMPLE))];
  const advice = "the format changed: run `pnpm sample`, and tell the readers";
  assert.deepEqual(shared.index, today.index, advice);
  assert.deepEqual(shared.chapters, today.chapters, advice);
  assert.deepEqual(shared.files.get("cover.png"), today.files.get("cover.png"), advice);
  // Another version of ffmpeg can write other bytes, but not a sound of another length.
  for (const { chapter } of shared.index.contents) {
    if (chapter) assert.ok(Math.abs((await listen(shared.files.get(chapter.audio)!)).ms - chapter.durationMs) <= 1);
  }
});

test("the examples of the specification follow the schema", async () => {
  const text = await readFile(new URL("../../../docs/spec/book-package.md", import.meta.url), "utf8");
  const examples = Array.from(text.matchAll(/^```json\n(.*?)^```/gms), ([, json]) => JSON.parse(json!));
  assert.equal(examples.length, 2);
  assert.deepEqual(problems("index", examples[0]), []);
  assert.deepEqual(problems("chapter", examples[1]), []);
});

const sentence = { at: 0, text: "Alice sat.", startMs: 0, endMs: 900, words: [{ from: 0, to: 5, startMs: 0, endMs: 400 }, { from: 6, to: 9 }] };
const chapterOf = (...blocks: object[]) => ({ blocks: [{ type: "text", sentences: [sentence] }, ...blocks] });

test("the schema accepts what later versions may add, and refuses what a reader could not use", () => {
  assert.deepEqual(problems("chapter", { ...chapterOf({ type: "table", rows: 3 }), mood: "calm" }), []);
  for (const wrong of [
    chapterOf({ type: "image" }),
    chapterOf({ type: "image", image: "../../secret.png" }),
    chapterOf({ type: "text", sentences: [] }),
    chapterOf({ type: "text", sentences: [{ ...sentence, endMs: undefined }] }),
    chapterOf({ type: "text", sentences: [{ ...sentence, words: [{ from: 0, to: 5, startMs: 0 }] }] }),
    chapterOf({ type: "text", sentences: [{ ...sentence, wordTranslations: [{ words: [], translation: "se sentó" }] }] }),
    { blocks: [{ type: "table" }] },
  ]) {
    assert.notDeepEqual(problems("chapter", JSON.parse(JSON.stringify(wrong))), [], JSON.stringify(wrong));
  }
});
