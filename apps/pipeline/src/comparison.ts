import type { Range } from "./ports.ts";
import { resembles, soundKey, soundsOf, wordsOf, type SpokenWord } from "./spoken-words.ts";

/**
 * Compares a text with what a transcriber heard when it was said. A transcriber spells what it hears in its own way,
 * so a word only differs when it could not be that way of writing the same sounds.
 */

/** Goes up when the same text and what was heard could be judged differently, here or in `spoken-words.ts`: finished chapters are then checked again. What only changes inside the reading of a formula raises `FORMULA_RULES` instead. */
export const COMPARISON = 1;

/** A run of words that do not match, as written and as heard. One side is empty when words were added or left out. */
export type Difference = { written: string; heard: string; /** How many words are wrong. */ words: number };

/** The most words that can stand for one, unless it is a number or a symbol. */
const FEW = 4;
/** The most words that can stand for a number or a symbol. */
const MANY = 40;
/** The most words that a name can be heard as. */
const NAME_PARTS = 3;
/** How many words of each side are compared at a time, so that the work grows with the text and not with its square. */
const WINDOW = 256;

/** How many words of each side are taken together, and how many of them are wrong. */
type Step = { written: number; heard: number; wrong: number };

/**
 * @param names the words that the Book uses as names, as `namesIn` finds them
 * @param readings where the text has the reading of a formula, in characters (code points). Only there may it be heard as a
 * formula is written, such as "x²", so a text without any is judged without those spellings.
 */
export function differences(text: string, heard: string, names?: ReadonlySet<string>, readings: Range[] = []): Difference[] {
  const [written, said] = [wordsOf(text, { names, readings }), wordsOf(heard, { transcribed: true, formulas: readings.length > 0 })];
  const result: Difference[] = [];
  let [atWritten, atSaid] = [0, 0];
  let open: { written: number; said: number; wrong: number } | undefined;
  const close = () => {
    if (open) result.push({ written: written.shown(open.written, atWritten), heard: said.shown(open.said, atSaid), words: open.wrong });
    open = undefined;
  };
  for (const step of alignment(written.words, said.words)) {
    if (step.wrong) {
      open ??= { written: atWritten, said: atSaid, wrong: 0 };
      open.wrong += step.wrong;
    } else close();
    atWritten += step.written;
    atSaid += step.heard;
  }
  close();
  return result;
}

/**
 * The steps that turn what was written into what was heard with the fewest wrong words. A text longer than the window
 * is taken a window at a time: only the first half of the best way through each is kept, since what follows can change
 * the rest. A step is only right when its words sound the same, whatever the length.
 */
function alignment(written: SpokenWord[], heard: SpokenWord[]): Step[] {
  const same = matcher(written, heard);
  const row = WINDOW + 1;
  const costs = new Int32Array(row * row);
  const [writtenTaken, heardTaken] = [new Uint8Array(row * row), new Uint8Array(row * row)];
  const steps: Step[] = [];
  let [fromWritten, fromHeard] = [0, 0];
  while (fromWritten < written.length || fromHeard < heard.length) {
    const height = Math.min(written.length - fromWritten, WINDOW);
    const width = Math.min(heard.length - fromHeard, WINDOW);
    for (let i = 0; i <= height; i++) {
      for (let j = 0; j <= width; j++) {
        let [cost, takeWritten, takeHeard] = [i || j ? Infinity : 0, 0, 0];
        const take = (a: number, b: number, wrong: number) => {
          if (a > i || b > j) return;
          const total = costs[(i - a) * row + j - b]! + wrong;
          if (total < cost) [cost, takeWritten, takeHeard] = [total, a, b];
        };
        same(fromWritten + i, fromHeard + j, (a, b) => take(a, b, 0));
        take(1, 1, 1);
        take(1, 0, 1);
        take(0, 1, 1);
        const cell = i * row + j;
        [costs[cell], writtenTaken[cell], heardTaken[cell]] = [cost, takeWritten, takeHeard];
      }
    }

    let [i, j] = [height, width];
    const last = fromWritten + height === written.length && fromHeard + width === heard.length;
    if (!last) {
      // The way through leaves the window where there are more words, at the place that is reached with the fewest wrong.
      const consider = (a: number, b: number) => {
        const less = costs[a * row + b]! - costs[i * row + j]!;
        if (less < 0 || (!less && a + b > i + j)) [i, j] = [a, b];
      };
      if (fromWritten + height < written.length) for (let b = width; b >= 0; b--) consider(height, b);
      if (fromHeard + width < heard.length) for (let a = height; a >= 0; a--) consider(a, width);
    }
    const found: Step[] = [];
    while (i || j) {
      const cell = i * row + j;
      const [a, b] = [writtenTaken[cell]!, heardTaken[cell]!];
      found.push({ written: a, heard: b, wrong: costs[cell]! - costs[(i - a) * row + j - b]! });
      [i, j] = [i - a, j - b];
    }
    let [doneWritten, doneHeard] = [0, 0];
    for (const step of found.reverse()) {
      if (!last && Math.max(doneWritten, doneHeard) >= WINDOW / 2) break;
      steps.push(step);
      doneWritten += step.written;
      doneHeard += step.heard;
    }
    fromWritten += doneWritten;
    fromHeard += doneHeard;
  }
  return steps;
}

/** Gives, for two places, how many words right before each can be the same sounds. */
function matcher(written: SpokenWord[], heard: SpokenWord[]) {
  const [writtenRuns, plainRuns] = [runsOf(written), runsOf(heard)];
  const asFormula = heard.map((word): SpokenWord => (word.formula ? { ...word, ...word.formula, long: true } : word));
  const formulaRuns = heard.some(({ formula }) => formula) ? runsOf(asFormula) : plainRuns;
  const keys = new Map<string, string>();
  const keyOf = (word: string): string => {
    const key = keys.get(word) ?? soundKey(word);
    keys.set(word, key);
    return key;
  };
  /** Whether a name, which a transcriber can only guess how to spell, was heard as the last words before a place. */
  const nameHeard = (word: SpokenWord, end: number, count: number): boolean => {
    // The first form is the word as it is spelled, and only a possessive is also looked for in what a contraction stands for.
    const like = (forms: string[]) => word.name.some((name) => (name.ending ? forms : forms.slice(0, 1)).some((form) => resembles(name, form, keyOf)));
    if (!like(plainRuns[count - 1]![end]!.forms)) return false;
    // When one of several heard words is the name by itself, the others were added.
    return count === 1 || !heard.slice(end - count, end).some(({ forms }) => like(forms));
  };

  return (i: number, j: number, found: (written: number, heard: number) => void): void => {
    const inReading = written[i - 1]?.reading === true;
    const [said, heardRuns] = inReading ? [asFormula, formulaRuns] : [heard, plainRuns];
    const [one, other] = [written[i - 1], said[j - 1]];
    if (one && other) {
      for (let count = 1; count <= Math.min(i, FEW); count++) {
        if (meet(writtenRuns[count - 1]![i]!.sounds, other.sounds) || (count === 1 && one.name.length && nameHeard(one, j, 1))) found(count, 1);
      }
      if (other.long) for (const count of longRuns(other, written, i)) found(count, 1);
      for (let count = 2; count <= Math.min(j, FEW); count++) {
        if (meet(heardRuns[count - 1]![j]!.sounds, one.sounds) || (count <= NAME_PARTS && one.name.length && nameHeard(one, j, count))) found(1, count);
      }
      if (one.long) for (const count of longRuns(one, said, j)) found(1, count);
    }
    if (one?.optional) found(1, 0);
    if (other?.optional && !isSignOf(other, written[i], inReading)) found(0, 1);
  };
}

/** Whether something heard before a word is a sign that belongs to its reading, and so was said: between two of its words, or just before the first. A hyphen that the reading has too is not one. */
function isSignOf({ formula, leads }: SpokenWord, next: SpokenWord | undefined, inReading: boolean): boolean {
  return !!formula && !!next?.reading && (inReading || !!leads) && !(next.joined && formula.forms.includes("minus"));
}

function meet(some: Set<string>, others: Set<string>): boolean {
  if (some.size > others.size) return meet(others, some);
  for (const one of some) if (others.has(one)) return true;
  return false;
}

/** Every way of saying the last words before each place, for one word, two and so on. */
function runsOf(words: SpokenWord[]): { forms: string[]; sounds: Set<string> }[][] {
  return Array.from({ length: FEW }, (_, more) =>
    Array.from({ length: words.length + 1 }, (_, end) => {
      if (end <= more) return { forms: [], sounds: new Set() };
      const run = words.slice(end - more - 1, end);
      const forms = run.reduce((all, { forms }) => all.flatMap((start) => forms.map((form) => start + form)).slice(0, 64), [""]);
      return { forms, sounds: new Set(forms.map(soundsOf)) };
    }),
  );
}

/** How many words before a place say a number or a symbol, when they are more than a few. */
function longRuns({ forms }: SpokenWord, words: SpokenWord[], end: number): number[] {
  const counts: number[] = [];
  let left = new Set(forms);
  for (let count = 1; left.size && count <= Math.min(end, MANY); count++) {
    const next = new Set<string>();
    for (const rest of left) for (const form of words[end - count]!.forms) if (rest.endsWith(form)) next.add(rest.slice(0, rest.length - form.length));
    if (next.delete("") && count > FEW) counts.push(count);
    left = next;
  }
  return counts;
}
