import { createHash } from "node:crypto";
import type { Aligner, Narration, Passage, Progress, Range, ToAlign, WordTimes } from "./ports.ts";

/** How many passages are aligned at once. What was found is kept after each batch. */
const BATCH = 30;
/** How far words may run into each other, or out of their sentence, and still be believed, in seconds. */
const SLACK = 0.05;
/** A shorter word could start and end in the same millisecond. */
const SHORTEST = 0.002;

/** Spaces as an aligner may see them, which are more than `\s` has. */
const SPACE = /[\s\u001C-\u001F\u0085]/;

/**
 * What an aligner is given for each word of a text: the word with the signs that touch it, which say how it is read.
 * What is written together and holds several words, such as "down—down", is cut where each one starts.
 */
export function tokensOf(text: string, words: Range[]): string[] {
  const characters = [...text];
  const tokens: string[] = [];
  words.forEach(({ from, to }, i) => {
    const previous = words[i - 1]?.to ?? 0;
    const next = words[i + 1]?.from ?? characters.length;
    let start = from;
    while (start > previous && !SPACE.test(characters[start - 1]!)) start--;
    // What is between two words written together goes with the first.
    if (i && start === previous) start = from;
    let end = to;
    while (end < next && !SPACE.test(characters[end]!)) end++;
    tokens.push(characters.slice(start, end).join(""));
  });
  return tokens;
}

export type AlignedChapter = {
  words: number;
  /** How many of them have no place. */
  unplaced: number;
  /** The sentences that the aligner could not work with. */
  failed: string[];
  /** How many were looked for now, since the rest had been before, and how long that took. */
  sought: { words: number; ms: number };
};

type Options = {
  /** Called when there is something to align, to free the memory that other models hold. */
  beforeAligning?: () => void;
  onProgress?: (done: number, of: number) => void;
  /** Told once for each list of sentences that is narrated, which is a chapter. */
  onChapter?: (chapter: AlignedChapter) => void;
};

/**
 * The same narration with the place of each word. It gives nothing until all the sentences are said, since loading the
 * aligner for each one would take longer than using it, so it holds them in memory.
 */
export function alignedNarration(narration: Narration, aligner: Aligner, progress: Progress, fingerprint: string, { beforeAligning = () => {}, onProgress = () => {}, onChapter = () => {} }: Options = {}): Narration {
  const { sampleRate } = narration;

  /** Where the words of each clip are. Undefined for those that the aligner could not work with. */
  async function timesOf(clips: ToAlign[]): Promise<{ times: (WordTimes | undefined)[]; sought: AlignedChapter["sought"] }> {
    const start = performance.now();
    const keys = clips.map((clip) => clipKey(aligner.id, clip));
    const times: (WordTimes | undefined)[] = [];
    for (const [i, { tokens }] of clips.entries()) times.push(tokens.length ? await progress.loadWordTimes(fingerprint, keys[i]!) : []);
    const left = clips.flatMap((_, i) => (times[i] ? [] : [i]));
    if (left.length) beforeAligning();
    for (let done = 0; done < left.length; done += BATCH) {
      onProgress(done, left.length);
      const batch = left.slice(done, done + BATCH);
      const found = await aligner.align(batch.map((i) => clips[i]!));
      for (const [j, i] of batch.entries()) {
        times[i] = found[j];
        if (found[j]) await progress.saveWordTimes(fingerprint, keys[i]!, found[j]);
      }
    }
    if (left.length) onProgress(left.length, left.length);
    return { times, sought: { words: left.reduce((sum, i) => sum + clips[i]!.tokens.length, 0), ms: left.length ? performance.now() - start : 0 } };
  }

  return {
    sampleRate,
    async *narrate(sentences) {
      const passages: Passage[] = [];
      for await (const passage of narration.narrate(sentences)) passages.push(passage);
      const clips = passages.map(({ samples, spoken }, i) => ({ samples: samples.subarray(spoken.from, spoken.to), sampleRate, tokens: tokensOf(sentences[i]!.text, sentences[i]!.words) }));
      const { times, sought } = await timesOf(clips);
      const places = clips.map(({ samples, tokens }, i) => placesIn(times[i] ?? tokens.map(() => undefined), samples.length, sampleRate));
      const all = places.flat();
      onChapter({ words: all.length, unplaced: all.filter((place) => !place).length, failed: sentences.flatMap(({ text }, i) => (times[i] ? [] : [text])), sought });
      for (const [i, passage] of passages.entries()) {
        const { from } = passage.spoken;
        yield { ...passage, words: places[i]!.map((place) => place && { from: from + place.from, to: from + place.to }) };
      }
    },
  };
}

/** What identifies an alignment: exactly what was aligned, and with what. */
const clipKey = (aligner: string, { samples, sampleRate, tokens }: ToAlign): string =>
  createHash("sha256").update(JSON.stringify([aligner, sampleRate, tokens])).update(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength)).digest("hex");

/**
 * Times as places in a clip of that many samples, in order and without overlaps. The aligner says each start and each end
 * on its own, so two words may share a little, and then they meet in the middle. When they share more, or the second is
 * before the first, one of them is wrong and nothing says which, so neither keeps its place.
 */
function placesIn(times: WordTimes, length: number, sampleRate: number): (Range | undefined)[] {
  const [slack, shortest] = [SLACK * sampleRate, SHORTEST * sampleRate];
  const places: (Range | undefined)[] = times.map((time) => {
    if (!time) return undefined;
    const [from, to] = [Math.round(time.start * sampleRate), Math.round(time.end * sampleRate)];
    if (from < -slack || to > length + slack) return undefined;
    const place = { from: Math.max(from, 0), to: Math.min(to, length) };
    return place.to - place.from >= shortest ? place : undefined;
  });
  const kept: number[] = [];
  places.forEach((place, i) => {
    if (!place) return;
    const last = kept.at(-1);
    const previous = last === undefined ? undefined : places[last]!;
    if (previous && place.from < previous.to) {
      const middle = Math.round((place.from + previous.to) / 2);
      if (previous.to - place.from > slack || place.from < previous.from || middle - previous.from < shortest || place.to - middle < shortest) {
        places[i] = places[kept.pop()!] = undefined;
        return;
      }
      previous.to = place.from = middle;
    }
    kept.push(i);
  });
  return places;
}
