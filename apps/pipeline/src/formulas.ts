import { createHash } from "node:crypto";
import { countWords, type Section } from "./book.ts";
import type { SpokenForms } from "./chapter.ts";
import { unlessUnusable } from "./illustrations.ts";
import { type BookContent, type FormulaDecision, type FormulaDecisions, type Illustration, type Image, type Line, type Picture, type Range, type Script } from "./ports.ts";
import { NOTICE, spokenForm, type Sayings, type Spoken } from "./spoken-form.ts";

/** A reading with more words than this is hard to follow by ear, so the notice is proposed instead. It is about nine seconds. */
const LONG = 25;

/** Where a formula is said: in a sentence, or before or after it when it stands between paragraphs. */
type Place = { /** Among all the places of its chapter. */ order: number; at: number; where: Range | "before" | "after" };
/** What a formula is in its Book: an image, or else a line of text. */
type Content = { source: string; image: Image; line?: undefined } | { line: Line; source?: undefined; image?: undefined };
/** A formula that a chapter shows, once for all its places there. `key` is made from what it is, so it is the same in the whole Book. */
export type FoundFormula = { key: string; places: Place[] } & Content;

/** What to propose for a reading. An empty one is none. */
export const sayingFor = (reading: string): FormulaDecision["say"] => (reading && countWords(reading) <= LONG ? "reading" : "notice");

/** What the voice says for a formula. Undefined when it is not one. */
export const saidFor = ({ reading, say }: FormulaDecision): string | undefined => (say === "nothing" ? undefined : say === "notice" ? NOTICE : reading);

export type FormulaFinder = {
  /** The formulas that a chapter shows: images, `math` written as a line, and pieces of text with something raised or lowered. */
  formulasIn(chapter: Section): Promise<FoundFormula[]>;
  /** What identifies the formula in a file of the Book. Undefined when the file cannot be used. */
  keyOf(source: string): Promise<string | undefined>;
};

export function formulaFinder(image: BookContent["image"]): FormulaFinder {
  const loaded = new Map<string, Promise<{ key: string; content: Content } | undefined>>();
  const load = (source: string) => {
    const known = loaded.get(source);
    if (known) return known;
    const work = image(source).then((found) => ({ key: `image-${createHash("sha256").update(found.data).digest("hex")}`, content: { source, image: found } }), unlessUnusable);
    loaded.set(source, work);
    return work;
  };
  const formulasIn = async (chapter: Section) => {
    const found = new Map<string, FoundFormula>();
    for (const { place, shown } of placesIn(chapter)) {
      const one = "text" in shown ? { key: lineKey(shown), content: { line: shown } } : await load(shown.source!);
      // One that is not in the file is not shown either.
      if (!one) continue;
      const before = found.get(one.key);
      if (before) before.places.push(place);
      else found.set(one.key, { key: one.key, places: [place], ...one.content });
    }
    return [...found.values()];
  };
  return { formulasIn, keyOf: async (source) => (await load(source))?.key };
}

const lineKey = ({ text, scripts = [] }: Line): string => `text-${createHash("sha256").update(JSON.stringify([text, scripts.map(({ from, to, type }) => [from, to, type])])).digest("hex")}`;

/** Every place of a chapter that shows a formula, in the order they are seen. */
function placesIn({ blocks, illustrations: { inside, between } }: Section): { place: Place; shown: Picture | Line }[] {
  const found: { place: Place; shown: Picture | Line }[] = [];
  const push = (shown: Picture | Line, place: Omit<Place, "order">) => void found.push({ place: { order: found.length, ...place }, shown });
  const add = (shown: Illustration, place: Omit<Place, "order">) => {
    // One that cannot be written as a line is not shown, and neither is a drawing that is not in a file.
    if (shown.type === "formula" && shown.line) push(shown.line, place);
    if (shown.type === "image" && shown.formula && shown.source !== undefined) push(shown, place);
  };
  let next = 0;
  for (let index = 0; index <= blocks.length; index++) {
    const beside = index ? blocks[index - 1]!.at(-1) : blocks[0]?.[0];
    for (; next < between.length && between[next]!.before === index; next++) {
      if (beside) add(between[next]!.shown, { at: beside.at, where: index ? "after" : "before" });
    }
    for (const { at, text } of blocks[index] ?? []) {
      const { scripts = [], shown = [] } = inside.get(at) ?? {};
      const pieces = piecesIn(text, scripts);
      let passed = 0;
      const addUntil = (offset: number) => {
        for (; passed < pieces.length && pieces[passed]!.where.from < offset; passed++) push(pieces[passed]!.line, { at, where: pieces[passed]!.where });
      };
      for (const one of shown) {
        addUntil(one.offset);
        add(one.shown, { at, where: { from: one.offset, to: one.offset } });
      }
      addUntil(Infinity);
    }
  }
  return found;
}

/** A longer piece is not one formula, and the model could not read it in the words it has. */
const LONGEST_PIECE = 300;
/** Ends a piece, like a space. */
const APART = /[\s—]/u;
const OPENING = new Map([["(", ")"], ["[", "]"], ["{", "}"]]);
const CLOSING = new Set(OPENING.values());

/**
 * The pieces of a sentence between spaces that have something raised or lowered, without the punctuation around them. One that
 * has a bracket without its pair goes on until it.
 */
function piecesIn(text: string, scripts: Script[]): { where: Range; line: Line }[] {
  if (!scripts.length) return [];
  const characters = [...text];
  const pairs = pairsIn(characters);
  const found: { where: Range; line: Line }[] = [];
  let passed = 0;
  for (const [i, script] of scripts.entries()) {
    if (script.from < passed || isMark(characters, script, scripts[i - 1])) continue;
    const { piece, until } = pieceAround(script, characters, pairs, passed);
    passed = until;
    if (piece.to - piece.from > LONGEST_PIECE) continue;
    // Those of the sentence, counted from the start of the piece.
    const own: Script[] = [];
    for (let j = i; j >= 0 && scripts[j]!.to > piece.from; j--) own.unshift(scripts[j]!);
    for (let j = i + 1; j < scripts.length && scripts[j]!.from < piece.to; j++) own.push(scripts[j]!);
    const count = (place: number) => Math.min(Math.max(place, piece.from), piece.to) - piece.from;
    found.push({ where: piece, line: { text: characters.slice(piece.from, piece.to).join(""), scripts: own.map(({ from, to, type }) => ({ from: count(from), to: count(to), type })) } });
  }
  return found;
}

/** Where the pair of each bracket is. */
function pairsIn(characters: string[]): Map<number, number> {
  const pairs = new Map<number, number>();
  const open: number[] = [];
  for (const [i, character] of characters.entries()) {
    if (OPENING.has(character)) open.push(i);
    else if (CLOSING.has(character)) {
      const start = open.at(-1);
      if (start === undefined || OPENING.get(characters[start]!) !== character) continue;
      open.pop();
      pairs.set(start, i).set(i, start);
    }
  }
  return pairs;
}

/** Without touching what is before `passed`. `until` is where the search for the next one goes on. */
function pieceAround(script: Range, characters: string[], pairs: ReadonlyMap<number, number>, passed: number): { piece: Range; until: number } {
  let [from, to] = [script.from, script.to];
  while (true) {
    while (from > passed && !APART.test(characters[from - 1]!)) from--;
    while (to < characters.length && !APART.test(characters[to]!)) to++;
    const until = to;
    const hasPair = (place: number) => pairs.has(place) && pairs.get(place)! >= from && pairs.get(place)! < to;
    while (from < script.from && (/["'“‘«¿¡,;:]/u.test(characters[from]!) || (OPENING.has(characters[from]!) && !hasPair(from)))) from++;
    while (to > script.to && (/[.,;:?…"'”’»]/u.test(characters[to - 1]!) || (CLOSING.has(characters[to - 1]!) && !hasPair(to - 1)) || (characters[to - 1] === "!" && to === characters.length))) to--;
    const piece = { from, to };
    if (to - from > LONGEST_PIECE) return { piece, until };
    for (let i = piece.from; i < piece.to; i++) {
      const pair = pairs.get(i);
      if (pair === undefined) continue;
      from = Math.min(from, Math.max(pair, passed));
      to = Math.max(to, pair + 1);
    }
    if (from === piece.from && to === piece.to) return { piece, until };
  }
}

/** Two letters that are more often a word with the mark of a note than two variables. */
const SHORT_WORDS = new Set("am an as at be by do go he if in is it me my no of oh on or so to up us we".split(" "));
/** They are raised to a power like a variable. */
const NAMES = new Set("sin cos tan cot sec csc sinh cosh tanh log ln lg exp det dim ker max min km cm mm nm ft yd mi sec kg".split(" "));

/** Whether something raised is the mark of a note, the end of an ordinal or of an abbreviation, or a trademark, and not part of a formula. */
function isMark(characters: string[], { from, to, type }: Script, previous: Script | undefined): boolean {
  if (type !== "sup" || (previous && previous.to === from)) return false;
  const raised = characters.slice(from, to).join("").toLowerCase();
  const before = characters[from - 1] ?? " ";
  if (/^(st|nd|rd|th)$/.test(raised)) return true;
  if (/^(tm|sm|®|©|™)$/.test(raised)) return true;
  let start = from;
  while (start > 0 && from - start <= LONGEST_PIECE && /\p{L}/u.test(characters[start - 1]!)) start--;
  const word = characters.slice(start, from).join("");
  if (/^(Mr|Mrs|Mme|Mlle|Dr|St|No|Co|Mc)$/.test(word + raised)) return true;
  if (!/^[[(]?(\d{1,3}[a-z]?|[a-z]|[*†‡§¶]+)[\])]?([,–-]\d{1,3})*$/.test(raised)) return false;
  if (/\s/.test(before)) return !/^[a-z]$/.test(raised) && !/[\p{L}\p{N}]/u.test(characters[to] ?? " ");
  if (/[.,;:!?…"'”’»]/u.test(before)) return true;
  const plain = word.toLowerCase();
  // A unit after a number, and a word anywhere else.
  if (plain === "in" && /\d\s?$/.test(characters.slice(Math.max(start - 2, 0), start).join(""))) return false;
  return !NAMES.has(plain) && ([...plain].length > 2 || SHORT_WORDS.has(plain));
}

/** How the sentences of a chapter are said, by their position. Only those where a formula is said are here. */
export function spokenForms({ blocks }: Section, formulas: FoundFormula[], decisions: FormulaDecisions): SpokenForms {
  const sayings = new Map<number, Required<Sayings>>();
  for (const { at, where, say } of sayingsIn(formulas, decisions)) {
    const own = sayings.get(at) ?? { before: [], inside: [], after: [] };
    sayings.set(at, own);
    if (typeof where === "string") own[where].push(say);
    else own.inside.push({ ...where, say });
  }
  const spoken = new Map<number, Spoken>();
  if (sayings.size) for (const { at, text } of blocks.flat()) if (sayings.has(at)) spoken.set(at, spokenForm(text, sayings.get(at)!));
  return spoken;
}

/** What is said at each place, in the order they are seen, since one formula can be in several. */
function sayingsIn(formulas: FoundFormula[], decisions: FormulaDecisions): (Place & { say: string })[] {
  return formulas
    .flatMap(({ key, places }) => {
      const say = decisions[key] && saidFor(decisions[key]);
      return say === undefined ? [] : places.map((place) => ({ ...place, say }));
    })
    .sort((a, b) => a.order - b.order);
}
