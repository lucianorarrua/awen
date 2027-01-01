import type { Range } from "../src/ports.ts";

/**
 * Measures an aligner without anybody listening: sentences said one by one are joined into clips, so where each one
 * starts is known, and the aligner, which is given only the sound and the words, has to find it again.
 * Measuring a real aligner takes narrated speech, which stays out of the repo, so here it is only checked that it can fail.
 */

/** A sentence as it was said, with what an aligner is given for each of its words. */
export type Said = { samples: Int16Array; spoken: Range; tokens: string[] };
/** Where a sentence starts in its clip, in seconds, and which of the clip's tokens is its first. */
type Start = { sentence: number; cut: number; onset: number; token: number };
export type Clip = { samples: Int16Array; sampleRate: number; tokens: string[]; starts: Start[] };
/** Where each token of a clip is, in seconds from its start, or undefined when the whole clip failed. */
export type Placed = ({ start: number; end: number } | undefined)[] | undefined;

/** What fits at once in the aligner that was chosen: 30 s and 1022 bytes. */
const MOST = { seconds: 28, bytes: 1022 };
const FRAME = 0.005;
/** How much quieter than the loud parts of a sentence its voice already is, in dB. */
const VOICE = -35;
/** What is asked of an aligner. Both are inclusive. */
export const BAR = { share: 0.95, seconds: 0.1, atLeast: 50 };

/** Joins sentences in order while they fit, with the pauses they ship with or with none. Both ways make the same clips. */
export function clipsOf(said: Said[], sampleRate: number, pauses: "shipped" | "none"): Clip[] {
  const groups: number[][] = [];
  let [seconds, bytes] = [Infinity, 0];
  said.forEach(({ samples, tokens }, i) => {
    const [length, size] = [samples.length / sampleRate, Buffer.byteLength(tokens.join(" ")) + 1];
    if (seconds + length >= MOST.seconds || bytes + size - 1 > MOST.bytes) {
      groups.push([]);
      [seconds, bytes] = [0, 0];
    }
    groups.at(-1)!.push(i);
    seconds += length;
    bytes += size;
  });
  return groups.map((group) => {
    const pieces = group.map((i) => (pauses === "shipped" ? said[i]!.samples : said[i]!.samples.slice(said[i]!.spoken.from, said[i]!.spoken.to)));
    const samples = new Int16Array(pieces.reduce((sum, { length }) => sum + length, 0));
    const tokens: string[] = [];
    let at = 0;
    const starts = group.map((sentence, i) => {
      samples.set(pieces[i]!, at);
      const { spoken, samples: whole, tokens: own } = said[sentence]!;
      const cut = at + (pauses === "shipped" ? spoken.from : 0);
      const start = { sentence, cut: cut / sampleRate, onset: cut / sampleRate + onsetOf(whole.subarray(spoken.from, spoken.to), sampleRate), token: tokens.length };
      tokens.push(...own);
      at += pieces[i]!.length;
      return start;
    });
    return { samples, sampleRate, tokens, starts };
  });
}

/** The level of each frame of 5 ms, in dB. */
function levels(samples: Int16Array, sampleRate: number): number[] {
  return Array.from({ length: Math.floor(samples.length / sampleRate / FRAME) }, (_, i) => {
    const [from, to] = [Math.round(i * FRAME * sampleRate), Math.round((i + 1) * FRAME * sampleRate)];
    let sum = 0;
    for (let j = from; j < to; j++) sum += samples[j]! ** 2;
    return 10 * Math.log10(Math.max(sum / (to - from), 1e-3));
  });
}

export const percentile = (values: number[], share: number): number => values.toSorted((a, b) => a - b)[Math.ceil(share * values.length) - 1] ?? NaN;

/** When the voice starts in what was said of one sentence, in seconds: its first frame that is loud enough. */
export function onsetOf(speech: Int16Array, sampleRate: number, voice = VOICE): number {
  const all = levels(speech, sampleRate);
  const threshold = percentile(all, 0.95) + voice;
  return Math.max(all.findIndex((level) => level > threshold), 0) * FRAME;
}

/** `error` is how late the first word was placed, in seconds, and undefined when it was not. */
export type Found = { clip: number; sentence: number; error: number | undefined; fromCut: number | undefined; hit: boolean };
export type Score = { found: Found[]; hits: number; needed: number; passes: boolean };

/** Every sentence but the first of each clip, which is almost given away. What is missing or does not add up is a miss. */
export function score(clips: Clip[], placed: Placed[]): Score {
  const found = clips.flatMap(({ tokens, starts }, clip) => {
    const words = placed[clip]?.length === tokens.length ? placed[clip] : undefined;
    return starts.slice(1).map(({ sentence, onset, cut, token }) => {
      const start = words?.[token]?.start;
      const error = start === undefined || !Number.isFinite(start) ? undefined : start - onset;
      // The sum of times in seconds is not exact, and 100 ms has to count.
      return { clip, sentence, error, fromCut: error === undefined ? undefined : start! - cut, hit: error !== undefined && Math.abs(error) <= BAR.seconds + 1e-9 };
    });
  });
  if (found.length < BAR.atLeast) throw new Error(`${found.length} starts are too few to measure with: ${BAR.atLeast} are needed`);
  const hits = found.filter(({ hit }) => hit).length;
  const needed = Math.ceil(found.length * BAR.share - 1e-9);
  return { found, hits, needed, passes: hits >= needed };
}

/** Aligners that do not listen, or listen badly. A measure that one of them passes measures nothing. */
export const FAKES = {
  /** Every character takes the same time. */
  proportional: (clip: Clip): Placed => {
    const lengths = clip.tokens.map((token) => token.length + 1);
    const all = lengths.reduce((sum, length) => sum + length, 0);
    const seconds = clip.samples.length / clip.sampleRate;
    let done = 0;
    return lengths.map((length) => ({ start: (seconds * done) / all, end: (seconds * (done += length)) / all }));
  },
  /** The same, moved to where the nearest pause ends. */
  snapped: (clip: Clip): Placed => {
    const ends = pauseEnds(clip);
    return FAKES.proportional(clip)!.map((word) => word && { ...word, start: nearest(ends, word.start) });
  },
  /** The same, told where the sentences start, though not which is which. */
  told: (clip: Clip): Placed => FAKES.proportional(clip)!.map((word) => word && { ...word, start: nearest(clip.starts.map(({ onset }) => onset), word.start) }),
};

/** An aligner's own answer, spoiled. */
export const SPOILED = {
  late: (placed: Placed): Placed => placed?.map((word) => word && { start: word.start + 0.15, end: word.end + 0.15 }),
  early: (placed: Placed): Placed => placed?.map((word) => word && { start: word.start - 0.15, end: word.end - 0.15 }),
  oneWordOff: (placed: Placed): Placed => placed?.map((_, i) => placed[i + 1]),
};

/** The clips with the words of the next one. What is answered has to be passed through `asIfOwn` to be scored. */
export const withOthersText = (clips: Clip[]): Clip[] => clips.map((clip, i) => ({ ...clip, tokens: clips[(i + 1) % clips.length]!.tokens }));
/** Each word takes the time of the one in the same place of the other text. */
export const asIfOwn = (clips: Clip[], placed: Placed[]): Placed[] => clips.map(({ tokens }, i) => placed[i] && tokens.map((_, token) => placed[i]![token]));

const nearest = (places: number[], to: number): number => places.reduce((best, place) => (Math.abs(place - to) < Math.abs(best - to) ? place : best), places[0] ?? to);

/** Where the voice comes back after 100 ms or more of silence. */
function pauseEnds({ samples, sampleRate }: Clip): number[] {
  const all = levels(samples, sampleRate);
  const threshold = percentile(all, 0.95) + VOICE;
  const ends: number[] = [];
  let quiet = Infinity;
  all.forEach((level, i) => {
    if (level <= threshold) return void quiet++;
    if (quiet * FRAME >= 0.1) ends.push(i * FRAME);
    quiet = 0;
  });
  return ends;
}
