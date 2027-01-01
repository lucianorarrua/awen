import assert from "node:assert/strict";
import { test } from "node:test";
import type { Section } from "../src/book.ts";
import { chapterKeys } from "../src/chapter.ts";

test("a finished chapter is another one when anything that it was made from changes", () => {
  const made = { voice: "rupert", decoder: "small", model: "voice 1", transcriber: "transcriber 1", aligner: "aligner 1", names: ["Alice"], start: 0, at: 0, text: "Alice sat." };
  const keyOf = ({ voice, decoder, model, transcriber, aligner, names, start, at, text }: typeof made) =>
    chapterKeys({ voice, decoder, model: { id: model }, transcriber: { id: transcriber }, aligner: { id: aligner }, names: new Set(names) } as unknown as Parameters<typeof chapterKeys>[0])({ start, blocks: [[{ at, text }]] } as unknown as Section);
  const changes: Partial<typeof made>[] = [
    { voice: "savannah" },
    { decoder: "full" },
    { model: "voice 2" },
    { transcriber: "transcriber 2" },
    { aligner: "aligner 2" },
    { names: ["Alice", "Mabel"] },
    { start: 1 },
    { at: 1 },
    { text: "Alice ran." },
  ];
  assert.equal(keyOf(made), keyOf({ ...made }));
  assert.equal(new Set([made, ...changes.map((change) => ({ ...made, ...change }))].map(keyOf)).size, changes.length + 1);
  // The order in which the names were found means nothing.
  assert.equal(keyOf({ ...made, names: ["Mabel", "Alice"] }), keyOf({ ...made, names: ["Alice", "Mabel"] }));
});
