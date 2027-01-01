import assert from "node:assert/strict";
import { test } from "node:test";
import { alignedNarration, tokensOf, type AlignedChapter } from "../src/alignment.ts";
import { wordsIn } from "../src/book.ts";
import { progressIn } from "../src/files.ts";
import { toNarrate } from "../src/narration.ts";
import { Refusal, type Aligner, type Narration, type WordTimes } from "../src/ports.ts";
import { tempFolder } from "./run.ts";

const tokens = (text: string) => tokensOf(text, wordsIn(text));

test("gives each word with the signs that touch it", () => {
  assert.deepEqual(tokens("“Oh dear!” said she (twice), in 1865."), ["“Oh", "dear!”", "said", "she", "(twice),", "in", "1865."]);
  assert.deepEqual(tokens("𝒜lice’s well-known 𝒜."), ["𝒜lice’s", "well-known", "𝒜."]);
});

test("cuts what holds several words where each one starts, and leaves out signs on their own", () => {
  assert.deepEqual(tokens("She fell down—down 1/16 — = 2."), ["She", "fell", "down—", "down", "1/", "16", "2."]);
  assert.deepEqual(tokens("(a)/(b) …"), ["(a)/(", "b)"]);
  assert.deepEqual(tokens("…"), []);
});

/** A thousand samples a second, so that samples and milliseconds are the same. */
const RATE = 1000;
/** Each sentence starts 200 ms into its passage and lasts a second, and each passage sounds different. Another voice says them all differently. */
const saidBy = (voice: number): Narration => ({
  sampleRate: RATE,
  async *narrate(sentences) {
    for (const [i, { words }] of sentences.entries()) yield { samples: new Int16Array(1500).fill(1000 * voice + i + 1), spoken: { from: 200, to: 1200 }, words: words.map(() => undefined) };
  },
});
/** Answers with what it is told for each sentence, known by its first word, and notes what it is asked. */
function scripted(answers: Record<string, WordTimes | undefined>, id = "scripted"): Aligner & { asked: string[][] } {
  const asked: string[][] = [];
  return {
    id,
    asked,
    check: async () => {},
    async align(clips) {
      assert.ok(clips.every(({ samples, sampleRate }) => samples.length === 1000 && sampleRate === RATE));
      asked.push(clips.map(({ tokens }) => tokens.join(" ")));
      return clips.map(({ tokens }) => answers[tokens[0]!]);
    },
    close() {},
  };
}
const at = (start: number, end: number) => ({ start: start / 1000, end: end / 1000 });
const sentences = (...texts: string[]) => toNarrate([texts.map((text, i) => ({ at: i, text }))]);

async function wordsPlaced(aligner: Aligner, texts: string[], more: { data?: string; told?: (chapter: AlignedChapter) => void; before?: () => void; voice?: number } = {}): Promise<([number, number] | undefined)[][]> {
  const placed = [];
  const aligned = alignedNarration(saidBy(more.voice ?? 0), aligner, progressIn(more.data ?? (await tempFolder())), "1-a", { beforeAligning: more.before, onChapter: more.told });
  for await (const { words, spoken, samples } of aligned.narrate(sentences(...texts))) {
    assert.deepEqual([spoken, samples.length], [{ from: 200, to: 1200 }, 1500]);
    placed.push(words.map((word) => word && ([word.from, word.to] as [number, number])));
  }
  return placed;
}

test("places each word in its passage, and leaves without a place those that were not found", async () => {
  const aligner = scripted({ Alice: [at(0, 400), undefined, at(600, 1000)], She: undefined });
  const told: AlignedChapter[] = [];
  assert.deepEqual(await wordsPlaced(aligner, ["Alice sat down.", "She slept.", "…"], { told: (chapter) => told.push(chapter) }), [[[200, 600], undefined, [800, 1200]], [undefined, undefined], []]);
  assert.deepEqual(aligner.asked, [["Alice sat down.", "She slept."]]);
  assert.deepEqual(told.map(({ words, unplaced, failed }) => ({ words, unplaced, failed })), [{ words: 5, unplaced: 3, failed: ["She slept."] }]);
});

test("words never overlap, go back or leave their sentence", async () => {
  const cases: [WordTimes, ([number, number] | undefined)[]][] = [
    // Two words that share up to 50 ms meet in the middle.
    [[at(0, 450), at(400, 700), at(700, 900)], [[200, 625], [625, 900], [900, 1100]]],
    // Nobody knows which one is wrong.
    [[at(0, 460), at(400, 700), at(700, 900)], [undefined, undefined, [900, 1100]]],
    [[at(0, 100), at(800, 900), at(300, 500)], [[200, 300], undefined, undefined]],
    [[at(0, 100), at(300, 300), at(500, 400)], [[200, 300], undefined, undefined]],
    // A little outside is brought in, and more is not believed.
    [[at(-50, 100), at(300, 400), at(900, 1050)], [[200, 300], [500, 600], [1100, 1200]]],
    [[at(-51, 100), at(300, 400), at(900, 1051)], [undefined, [500, 600], undefined]],
    // Too short to have a start and an end that differ, in milliseconds.
    [[at(0, 100), at(300, 301), at(500, 510)], [[200, 300], undefined, [700, 710]]],
    // One inside the other, by little: the middle would leave it without length.
    [[at(0, 500), at(460, 470), at(600, 700)], [undefined, undefined, [800, 900]]],
  ];
  for (const [times, expected] of cases) assert.deepEqual(await wordsPlaced(scripted({ Alice: times }), ["Alice sat down."]), [expected]);
});

test("looks for the words of a passage once, unless the aligner changes or could not work with it", async () => {
  const data = await tempFolder();
  const answers = { Alice: [at(0, 400), at(500, 900)], She: undefined };
  let stopped = 0;
  const before = () => stopped++;
  const first = scripted(answers);
  await wordsPlaced(first, ["Alice sat.", "She slept."], { data, before });
  const second = scripted({ She: [at(0, 100), at(200, 900)] });
  assert.deepEqual(await wordsPlaced(second, ["Alice sat.", "She slept."], { data, before }), [[[200, 600], [700, 1100]], [[200, 300], [400, 1100]]]);
  assert.deepEqual(second.asked, [["She slept."]]);
  assert.equal(stopped, 2);
  // Nothing left to look for, so nothing has to make room for it.
  await wordsPlaced(second, ["Alice sat.", "She slept."], { data, before });
  assert.deepEqual([second.asked.length, stopped], [1, 2]);
  const other = scripted(answers, "another");
  await wordsPlaced(other, ["Alice sat."], { data });
  assert.deepEqual(other.asked, [["Alice sat."]]);
});

test("looks for the same words again when they sound different", async () => {
  const data = await tempFolder();
  await wordsPlaced(scripted({ Alice: [at(0, 400), at(500, 900)] }), ["Alice sat."], { data });
  const again = scripted({ Alice: [at(0, 300), at(300, 800)] });
  assert.deepEqual(await wordsPlaced(again, ["Alice sat."], { data, voice: 1 }), [[[200, 500], [500, 1000]]]);
  assert.deepEqual(again.asked, [["Alice sat."]]);
});

test("frees the memory of the other models before the aligner starts", async () => {
  const events: string[] = [];
  const aligner = scripted({ Alice: [at(0, 400), at(500, 900)] });
  const noted: Aligner = { ...aligner, align: (clips) => (events.push("align"), aligner.align(clips)) };
  await wordsPlaced(noted, ["Alice sat."], { before: () => events.push("free") });
  assert.deepEqual(events, ["free", "align"]);
});

test("keeps what was found when the aligner stops in the middle of a long chapter", async () => {
  const data = await tempFolder();
  const texts = Array.from({ length: 70 }, (_, i) => `Alice sat ${i}.`);
  const good = scripted({ Alice: [at(0, 100), at(200, 300), at(400, 500)] });
  let batches = 0;
  const stops: Aligner = { ...good, align: async (clips) => (++batches === 3 ? Promise.reject(new Refusal("it stopped")) : good.align(clips)) };
  await assert.rejects(wordsPlaced(stops, texts, { data }), /it stopped/);
  const kept = good.asked.flat().length;
  assert.ok(kept >= 30 && kept < 70);
  good.asked.length = 0;
  await wordsPlaced(good, texts, { data });
  assert.equal(good.asked.flat().length, 70 - kept);
});
