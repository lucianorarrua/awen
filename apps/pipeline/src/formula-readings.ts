import { createHash } from "node:crypto";
import { countWords, type Section } from "./book.ts";
import type { FoundFormula } from "./formulas.ts";
import { Refusal, UnusableAnswer, type FormulaReader, type Image, type Progress, type ProposedReading, type Tokens } from "./ports.ts";

/** Goes up when the same formula would be asked for otherwise, or its answer checked otherwise. What was proposed before is then asked again. */
const VERSION = 1;
/** What one request carries at most. Its images are written as text, which takes a third more. */
const REQUEST = { images: 20, formulas: 40, bytes: 6_000_000 };
/** How many times a formula is asked for when its answer cannot be used. */
const TRIES = 2;
/** How many requests in a row can give nothing. More than it takes to find by halves the one that is refused. */
const WASTED = 12;
/** How much goes with a formula on each side, of its sentence and of the one beside it, in characters. */
const CONTEXT = 600;
const MOST_WORDS = 60;
/** In UTF-16 units. Longer than any reading, and looked at before anything else. */
const MOST_LENGTH = 2_000;

/** A formula of a chapter, with its image as it is sent when it is asked for. */
export type ShownFormula = FoundFormula & { flat?: Image };
export type Proposals = Map<string, ProposedReading>;

/** A reading as the voice can say it. Undefined when it has anything but words, or too many of them. */
export function checkedReading(reading: string): string | undefined {
  if (reading.length > MOST_LENGTH) return undefined;
  const text = reading.normalize("NFC").replace(/\s+/g, " ").trim().replace(/[\s.,]+$/, "");
  // A small raised letter is a letter too, and the voice would not know what to do with it.
  return text === text.normalize("NFKC") && /^[\p{Script=Latin} ,'’-]+$/u.test(text) && /\p{L}/u.test(text) && countWords(text) <= MOST_WORDS ? text : undefined;
}

type Job = { fingerprint: string; title: string; reader: FormulaReader; progress: Progress };

/** Asks how formulas are read, and keeps every answer as soon as it comes, so that none is asked for twice. */
export function readingsOf({ fingerprint, title, reader, progress }: Job) {
  const keyOf = (formula: FoundFormula) => createHash("sha256").update(JSON.stringify([VERSION, reader.id, formula.key])).digest("hex");
  const proposals: Proposals = new Map();
  const tokens: Tokens = { input: 0, output: 0 };
  let [requests, wasted, answered] = [0, 0, 0];

  const save = async (formula: ShownFormula, proposed: ProposedReading) => {
    await progress.saveReading(fingerprint, keyOf(formula), proposed);
    proposals.set(formula.key, proposed);
    answered++;
  };
  /** Undefined when the request got no answer that can be used. */
  const ask = async (chapter: Section, formulas: ShownFormula[], around: ReturnType<typeof aroundIn>) => {
    requests++;
    try {
      const answer = await reader.read({ book: title, chapter: chapter.title, formulas: formulas.map((formula) => ({ ...around(formula), ...(formula.line ? { line: formula.line } : { image: formula.flat! }) })) });
      add(tokens, answer.tokens);
      return answer.formulas;
    } catch (error) {
      if (!(error instanceof UnusableAnswer)) throw error;
      add(tokens, error.tokens);
      return undefined;
    }
  };

  return {
    /** Takes what an earlier run was told about a formula, and says whether there was anything. */
    async load(formula: FoundFormula): Promise<boolean> {
      const saved = await progress.loadReading(fingerprint, keyOf(formula));
      if (saved) proposals.set(formula.key, saved);
      return saved !== undefined;
    },
    /** What each formula of a chapter is proposed to be read as. One that is not there has not been answered for good. Rejects as `LanguageModel.ask` does, except for an answer that cannot be used: after many of those in a row, in any chapters, it rejects with a `Refusal` if there is something left to ask. */
    async ask(chapter: Section, formulas: ShownFormula[], onAnswer: (done: number) => void): Promise<void> {
      const around = aroundIn(chapter);
      const groups = batchesOf(formulas).map((group) => ({ group, tries: 0 }));
      while (groups.length) {
        if (wasted >= WASTED) throw new Refusal(`${WASTED} requests in a row got no answer that can be used, so no more is asked in this run. Run the same command again to ask for the formulas that are left.`);
        const { group, tries } = groups.shift()!;
        const answers = await ask(chapter, group, around);
        const again: ShownFormula[] = [];
        for (const [i, formula] of group.entries()) {
          const answer = answers?.[i];
          const reading = answer?.isFormula ? checkedReading(answer.reading) : "";
          if (answer && reading !== undefined) await save(formula, { isFormula: answer.isFormula, reading });
          else again.push(formula);
        }
        onAnswer(answered);
        wasted = again.length < group.length ? 0 : wasted + 1;
        if (!again.length) continue;
        // What was refused would be again, but not always for all of them.
        const tried = answers ? tries + 1 : tries;
        if (tried >= TRIES || (!answers && group.length === 1)) for (const formula of again) await save(formula, {});
        else if (again.length < group.length || group.length === 1) groups.unshift({ group: again, tries: tried });
        else {
          const half = Math.ceil(group.length / 2);
          groups.unshift({ group: group.slice(0, half), tries: tried }, { group: group.slice(half), tries: tried });
        }
      }
    },
    proposals,
    /** What was asked up to now. */
    used: () => ({ requests, tokens }),
  };
}

function add(tokens: Tokens, more: Tokens): void {
  tokens.input += more.input;
  tokens.output += more.output;
}

function batchesOf(formulas: ShownFormula[]): ShownFormula[][] {
  const batches: ShownFormula[][] = [];
  let [images, bytes] = [0, 0];
  for (const formula of formulas) {
    const size = formula.flat?.data.length ?? 0;
    const last = batches.at(-1);
    if (last && last.length < REQUEST.formulas && images + (size ? 1 : 0) <= REQUEST.images && bytes + size <= REQUEST.bytes) {
      last.push(formula);
      [images, bytes] = [images + (size ? 1 : 0), bytes + size];
    } else {
      batches.push([formula]);
      [images, bytes] = [size ? 1 : 0, size];
    }
  }
  return batches;
}

/**
 * Finds the text on each side of the first place where a chapter shows a formula: the end of its sentence, or its start, when
 * it stands between paragraphs. Something can go between both as they are.
 */
export function aroundIn({ blocks }: Section): (formula: FoundFormula) => { before: string; after: string } {
  const sentences = blocks.flat();
  const indexes = new Map(sentences.map(({ at }, i) => [at, i]));
  const split = new Map<number, string[]>();
  const charactersOf = (index: number): string[] => {
    const known = split.get(index);
    if (known) return known;
    const characters = [...(sentences[index]?.text ?? "")];
    split.set(index, characters);
    return characters;
  };
  return ({ places: [place] }) => {
    const { at, where } = place!;
    const index = indexes.get(at)!;
    const characters = charactersOf(index);
    const { from, to } = where === "before" ? { from: 0, to: 0 } : where === "after" ? { from: characters.length, to: characters.length } : where;
    const before = `${charactersOf(index - 1).slice(-CONTEXT).join("")} ${characters.slice(Math.max(from - CONTEXT, 0), from).join("")}`.trimStart();
    const after = `${characters.slice(to, to + CONTEXT).join("")} ${charactersOf(index + 1).slice(0, CONTEXT).join("")}`.trimEnd();
    return { before: /(^|[\s([“‘])$/.test(before) ? before : `${before} `, after: /^($|[\s.,;:!?)\]”’])/.test(after) ? after : ` ${after}` };
  };
}
