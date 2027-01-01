import assert from "node:assert/strict";
import { test } from "node:test";
import { asIfOwn, BAR, clipsOf, FAKES, onsetOf, score, SPOILED, withOthersText, type Clip, type Placed, type Said } from "./alignment-gate.ts";

const RATE = 8000;

/** Numbers that look random and are always the same. */
function dice(seed: number): (from: number, to: number) => number {
  let state = seed;
  return (from, to) => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return from + (to - from) * (state / 0x7fffffff);
  };
}

/** Sentences of tones, one for each word, with its own pace and with pauses inside. 40 ms of quiet go before and after, as the trimming leaves. */
function speech(count: number): { said: Said[]; words: { start: number; end: number }[][] } {
  const roll = dice(7);
  const words: { start: number; end: number }[][] = [];
  const said = Array.from({ length: count }, () => {
    const pace = roll(0.035, 0.1);
    let at = 0.04;
    const own: { start: number; end: number }[] = [];
    const tokens = Array.from({ length: Math.round(roll(3, 16)) }, () => {
      const token = "a".repeat(Math.round(roll(1, 11)));
      own.push({ start: at, end: (at += 0.05 + pace * token.length) });
      at += roll(0, 1) < 0.2 ? roll(0.15, 0.6) : 0.01;
      return token;
    });
    const spoken = { from: 0, to: Math.round((own.at(-1)!.end + 0.04) * RATE) };
    const samples = new Int16Array(spoken.to + Math.round((roll(0, 1) < 0.5 ? 0.3 : 0.6) * RATE));
    for (const { start, end } of own) for (let i = Math.round(start * RATE); i < end * RATE; i++) samples[i] = Math.round(8000 * Math.sin(i));
    words.push(own);
    return { samples, spoken, tokens };
  });
  return { said, words };
}

const { said, words } = speech(150);
/** Where every word really is, give or take 40 ms. */
const good = (clips: Clip[]): Placed[] => {
  const roll = dice(3);
  return clips.map(({ starts }) => starts.flatMap(({ sentence, cut }) => words[sentence]!.map(({ start, end }) => ({ start: cut + start + roll(-0.04, 0.04), end: cut + end }))));
};

for (const pauses of ["shipped", "none"] as const) {
  test(`tells a good aligner from those that do not listen, with pauses: ${pauses}`, () => {
    const clips = clipsOf(said, RATE, pauses);
    const answer = good(clips);
    assert.deepEqual([score(clips, answer).passes, score(clips, answer).hits], [true, score(clips, answer).found.length]);

    for (const [name, fake] of Object.entries(FAKES)) {
      assert.equal(score(clips, clips.map(fake)).passes, false, name);
    }
    for (const [name, spoil] of Object.entries(SPOILED)) assert.equal(score(clips, answer.map(spoil)).passes, false, name);
    const others = withOthersText(clips).map((_, i) => answer[(i + 1) % clips.length]);
    assert.equal(score(clips, asIfOwn(clips, others)).passes, false, "another clip's text");
  });
}

test("joins sentences in order while they fit, and hides where", () => {
  const clips = clipsOf(said, RATE, "shipped");
  assert.deepEqual(clips.flatMap(({ starts }) => starts.map(({ sentence }) => sentence)), said.map((_, i) => i));
  for (const { samples, tokens, starts } of clips) {
    assert.ok(samples.length / RATE < 28 && Buffer.byteLength(tokens.join(" ")) <= 1022);
    assert.deepEqual(tokens, starts.flatMap(({ sentence }) => said[sentence]!.tokens));
  }
  assert.deepEqual(clipsOf(said, RATE, "none").map(({ tokens }) => tokens), clips.map(({ tokens }) => tokens));
});

test("hears where the voice starts to within a frame", () => {
  const { samples, spoken } = said[0]!;
  assert.ok(Math.abs(onsetOf(samples.subarray(spoken.from, spoken.to), RATE) - words[0]![0]!.start) <= 0.005);
});

test("counts 100 ms in, and whatever is missing or does not add up as a miss", () => {
  const clips = clipsOf(said, RATE, "shipped");
  const exact = (shift: number): Placed[] => clips.map(({ tokens, starts }) => {
    const placed: Placed = tokens.map(() => ({ start: 0, end: 0 }));
    for (const { token, onset } of starts) placed[token] = { start: onset + shift, end: onset + 1 };
    return placed;
  });
  const all = score(clips, exact(0.1)).found.length;
  assert.equal(score(clips, exact(0.1)).hits, all);
  assert.equal(score(clips, exact(-0.1)).hits, all);
  assert.equal(score(clips, exact(0.101)).hits, 0);
  assert.equal(score(clips, exact(0)).needed, Math.ceil(all * BAR.share));

  const inFirst = clips[0]!.starts.length - 1;
  for (const broken of [undefined, exact(0)[0]!.slice(1), clips[0]!.tokens.map(() => undefined), clips[0]!.tokens.map(() => ({ start: NaN, end: NaN }))]) {
    assert.equal(score(clips, [broken, ...exact(0).slice(1)]).hits, all - inFirst);
  }
  assert.throws(() => score(clips.slice(0, 2), exact(0).slice(0, 2)), /too few/);
});
