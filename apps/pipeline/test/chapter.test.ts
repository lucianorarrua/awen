import assert from "node:assert/strict";
import { test } from "node:test";
import type { Section } from "../src/book.ts";
import { chapterKeys } from "../src/chapter.ts";
import { passageKey } from "../src/narration.ts";
import { spokenForm } from "../src/spoken-form.ts";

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

test("what was made of a chapter without formulas is still found", () => {
  const made = { voice: "rupert", decoder: "small", model: { id: "voice 1" }, transcriber: { id: "transcriber 1" }, aligner: { id: "aligner 1" }, names: new Set(["Alice"]) } as unknown as Parameters<typeof chapterKeys>[0];
  const chapter = { start: 0, blocks: [[{ at: 0, text: "Alice sat." }, { at: 9, text: "She slept." }]] } as unknown as Section;
  // As they were before formulas were read. With others, hours of narration would be made again.
  const before = "329e7e2965026dde99dca686ca9957dd2307b759c9d938658ba5154fcfb2ae6d";
  assert.equal(chapterKeys(made)(chapter), before);
  assert.equal(passageKey("voice 1", "Alice sat.", { voice: "rupert", decoder: "small", seed: 1 }), "1233d0d4fec009b0f7e802980fdb11f74e1e953875db1c1e8f6c1c4774c23dbc");

  const keyWith = (...says: string[]) => chapterKeys(made)(chapter, new Map([[9, spokenForm("She slept.", { after: says })]]));
  assert.equal(new Set([before, keyWith("x squared"), keyWith("x cubed")]).size, 3);
});
