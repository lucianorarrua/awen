import { visibleCharacters, type Section } from "./book.ts";
import type { Terminal } from "./choose.ts";
import { asRanges } from "./chapter-numbers.ts";
import type { LeftOut } from "./illustrations.ts";
import { printable } from "./listing.ts";
import type { FinishedChapter, Tokens } from "./ports.ts";
import type { TranslationRun } from "./translation.ts";

/** How much is shown of a passage to listen to, or of a sentence without a full translation: characters of its text and of each difference, and how many of these. */
const SHOWN = { text: 200, words: 60, differences: 8, leftOut: 20 };

export type Failure = { chapter: Section; reason: string };

export type Outcome = {
  /** The package, as this run wrote it last, with its size in bytes. Undefined when it wrote none. */
  output: { path: string; size: number; chapters: ReadonlySet<Section> } | undefined;
  /** Those that were asked for, in order. */
  asked: Section[];
  numberOf(chapter: Section): number;
  /** Those that are finished, whichever run made them. */
  made: ReadonlyMap<Section, FinishedChapter>;
  /** Of those, the ones that an earlier run made with their formulas read otherwise, and that this one did not get to make again. */
  replaced: ReadonlySet<Section>;
  failures: Failure[];
  /** Those with formulas that the person has not accepted yet, and the command to do it. */
  waiting: { chapters: ReadonlySet<Section>; command: string };
  translation: TranslationRun;
  /** The chapters whose translating was cut short, while that of the next ones went on. */
  untranslated: Failure[];
  /** Why translating stopped for good, if it did. */
  translationStopped: string | undefined;
  /** What these chapters show in the book and not in the package. */
  leftOut: LeftOut[];
  /** How long this run took to place words, and to listen and say again, in milliseconds. */
  took: { aligning: number; checking: number };
  /** The command that continues from here. */
  command: string;
};

/** Says what a run made, what it did not and why, and what is worth listening to. Returns whether something is left to do. */
export function report({ output, asked, numberOf, made, replaced, failures, waiting, translation, untranslated, translationStopped, leftOut, took, command }: Outcome, stdout: Terminal["stdout"]): boolean {
  const say = (text: string) => void stdout.write(text);
  const named = (chapters: Section[]) => `${chapters.length === 1 ? "chapter" : "chapters"} ${asRanges(chapters.map(numberOf))}`;
  const finished = asked.filter((chapter) => made.has(chapter) && !replaced.has(chapter));
  const failed = new Set(failures.map(({ chapter }) => chapter));
  const unreached = asked.filter((chapter) => (!made.has(chapter) || replaced.has(chapter)) && !failed.has(chapter) && !waiting.chapters.has(chapter));
  const unread = asked.filter((chapter) => waiting.chapters.has(chapter));
  const older = unread.filter((chapter) => made.has(chapter));
  const unpackaged = finished.filter((chapter) => !output?.chapters.has(chapter));
  const incomplete = finished.filter((chapter) => translation.unfinished.has(chapter));

  say(`\nMade ${finished.length} of ${asked.length} ${asked.length === 1 ? "chapter" : "chapters"}${finished.length ? `: ${asRanges(finished.map(numberOf))}` : ""}.\n`);
  if (output) say(`Saved ${printable(output.path)} (${(output.size / 1e6).toLocaleString("en", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB).\n`);
  if (unpackaged.length) say(`It ended before it wrote the package with ${named(unpackaged)}. Nothing of ${unpackaged.length === 1 ? "it" : "them"} has to be made again.\n`);
  if (failures.length) say("These failed:\n");
  for (const { chapter, reason } of failures) say(`\n  Chapter ${numberOf(chapter)}  ${printable(chapter.title)}\n    ${reason}${made.has(chapter) ? "\n    It stays as an earlier run made it." : ""}\n`);
  if (failures.length) say("\n");
  if (unreached.length) say(`The run ended before ${named(unreached)}.\n`);
  if (unread.length) say(`Not narrated until you check how ${unread.length === 1 ? "its" : "their"} formulas are read: ${named(unread)}. Do it with:\n  ${printable(waiting.command)}\n`);
  if (older.length) say(`Of ${older.length === 1 ? "it" : "them"}, ${named(older)} ${older.length === 1 ? "stays as it was" : "stay as they were"} made before, and ${older.length === 1 ? "its" : "their"} formulas are not read yet.\n`);
  const stale = asked.filter((chapter) => replaced.has(chapter) && output?.chapters.has(chapter));
  if (stale.length) say(`The package still has ${named(stale)} as ${stale.length === 1 ? "it was" : "they were"} made before, until ${stale.length === 1 ? "it is" : "they are"} made again.\n`);
  for (const { chapter, reason } of untranslated) say(`The translating of chapter ${numberOf(chapter)} was cut short: ${reason}\n`);
  if (translationStopped) say(`Translating stopped: ${translationStopped}\n`);
  if (incomplete.length) say(`Made without full translation: ${named(incomplete)}.\n`);
  const left = failures.length > 0 || unread.length > 0 || unreached.length > 0 || unpackaged.length > 0 || incomplete.length > 0 || translationStopped !== undefined || leftOut.some(({ again }) => again);
  if (left) say(`To do what is left, run:\n  ${printable(command)}\n`);

  reportTranslation(translation, numberOf, say);
  reportLeftOut(leftOut, numberOf, say);
  const chapters = finished.map((chapter) => ({ number: numberOf(chapter), findings: made.get(chapter)!.findings }));
  if (chapters.length) {
    reportWords(chapters, took.aligning, say);
    reportPassages(chapters, took.checking, say);
  }
  return left;
}

type Say = (text: string) => void;
type Found = { number: number; findings: FinishedChapter["findings"] }[];
const count = (n: number): string => n.toLocaleString("en");
const total = (chapters: Found, value: (findings: Found[number]["findings"]) => number): number => chapters.reduce((sum, { findings }) => sum + value(findings), 0);

/** What asking a language model took. */
export const usage = (requests: number, { input, output }: Tokens): string => `${count(requests)} ${requests === 1 ? "request" : "requests"}, which read ${count(input)} tokens and wrote ${count(output)}`;

/** What translating used, and what it could not complete. */
function reportTranslation({ requests, tokens, incomplete }: TranslationRun, numberOf: Outcome["numberOf"], say: Say): void {
  if (requests) say(`Translated in ${usage(requests, tokens)}.\n`);
  if (!incomplete.length) return;
  say(`${incomplete.length === 1 ? "This sentence is" : `These ${incomplete.length} sentences are`} not fully translated:\n`);
  for (const { chapter, text, missing } of incomplete) {
    say(`\n  Chapter ${numberOf(chapter)}  ${printable(clipped(text, SHOWN.text))}\n    ${missing ? `no meaning for ${printable(clipped(missing.map((word) => `"${word}"`).join(", "), SHOWN.text))}` : "no translation"}\n`);
  }
}

/** What could not be shown. Another run would do no better with most of it, and then it does not count as something left to do. */
function reportLeftOut(leftOut: LeftOut[], numberOf: Outcome["numberOf"], say: Say): void {
  if (!leftOut.length) return;
  const times = new Map<string, number>();
  for (const { chapter, what, reason } of leftOut) {
    const line = `Chapter ${numberOf(chapter)}  ${printable(clipped(what, SHOWN.text))}: ${printable(clipped(reason, SHOWN.text))}`;
    times.set(line, (times.get(line) ?? 0) + 1);
  }
  say(`\n${leftOut.length === 1 ? "One thing that the book shows is" : `${count(leftOut.length)} things that the book shows are`} not in the package:\n`);
  for (const [line, amount] of [...times].slice(0, SHOWN.leftOut)) say(`  ${line}${amount > 1 ? ` (${amount} times)` : ""}\n`);
  if (times.size > SHOWN.leftOut) say(`  and ${count(times.size - SHOWN.leftOut)} more\n`);
}

/** How many words the reader cannot follow, and the sentences where that is because the aligner failed. */
function reportWords(chapters: Found, aligningMs: number, say: Say): void {
  const [words, unplaced] = [total(chapters, (one) => one.words), total(chapters, (one) => one.unplaced)];
  const found = unplaced ? `${count(unplaced)} of ${count(words)} words ${unplaced === 1 ? "has" : "have"} no place in the audio.` : "Every word was placed in the audio.";
  say(`\n${found}${aligningMs ? ` Aligning took ${clock(aligningMs)}.` : ""}\n`);
  const unaligned = chapters.flatMap(({ number, findings }) => findings.unaligned.map((text) => ({ number, text })));
  if (!unaligned.length) return;
  say(`The aligner could not work with ${unaligned.length === 1 ? "this sentence" : `these ${unaligned.length} sentences`}:\n`);
  for (const { number, text } of unaligned) say(`\n  Chapter ${number}  ${printable(clipped(text, SHOWN.text))}\n`);
}

/** Which passages a person should listen to, and where they are. */
function reportPassages(chapters: Found, checkingMs: number, say: Say): void {
  const [passages, redone] = [total(chapters, (one) => one.passages), total(chapters, (one) => one.redone)];
  const share = ((100 * redone) / Math.max(passages, 1)).toLocaleString("en", { maximumFractionDigits: 1 });
  say(`\n${redone} of ${passages} passages ${redone === 1 ? "was" : "were"} said again (${share}%).${checkingMs ? ` Listening and saying again took ${clock(checkingMs)}.` : ""}\n`);
  const toListen = chapters.flatMap(({ number, findings }) => findings.toListen.map((one) => ({ number, ...one })));
  if (!toListen.length) return say("Every passage was heard as it is written.\n");
  say(`Listen to ${toListen.length === 1 ? "this passage, which was" : `these ${toListen.length} passages, which were`} still not heard as written:\n`);
  for (const { number, at, text, spoken, differences } of toListen) {
    const found = differences.slice(0, SHOWN.differences).map((one) => {
      const [written, heard] = [clipped(one.written, SHOWN.words), clipped(one.heard, SHOWN.words)];
      return !heard ? `"${written}" not heard` : !written ? `"${heard}" added` : `"${written}" heard as "${heard}"`;
    });
    const more = differences.length - found.length;
    if (more) found.push(`and ${more} more`);
    // Rounded down, so that going there never misses how it starts.
    say(`\n  Chapter ${number} at ${clock(Math.floor(at) * 1000)}  ${printable(clipped(text, SHOWN.text))}\n${spoken === undefined ? "" : `    read as: ${printable(clipped(spoken, SHOWN.text))}\n`}    ${printable(found.join(", "))}\n`);
  }
}

function clipped(text: string, most: number): string {
  const start = visibleCharacters(text, most + 1);
  return start.length > most ? `${start.slice(0, most).join("").trimEnd()}…` : text;
}

export function clock(ms: number): string {
  const seconds = Math.round(ms / 1000);
  const pair = (value: number) => `${value}`.padStart(2, "0");
  return `${Math.floor(seconds / 3600)}:${pair(Math.floor(seconds / 60) % 60)}:${pair(seconds % 60)}`;
}
