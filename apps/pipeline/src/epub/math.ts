import { isText, type Element } from "domhandler";
import type { Run, Script } from "../ports.ts";
import { childElements, cleanText, nameOf } from "./markup.ts";

/** A formula that cannot be written as a line of text without saying something else. The message says what it has. */
export class UnsupportedMath extends Error {}

type Piece = { text: string; script?: Script["type"] };
/** A part of a formula, already written. `kind` says what may touch it without a space or brackets. */
type Part = { pieces: Piece[]; kind: "name" | "number" | "operator" | "text" | "space" | "whole" | "root" | "fraction" | "row" };

const ROWS = new Set("math mrow mstyle mpadded".split(" "));
/** They have a meaning and no ink: function application, and the times and comma that are not written. */
const UNSEEN = /[\u2061-\u2063]/g;
/** The plus of a mixed number, such as 2½, which without it would be a product. */
const UNSEEN_PLUS = /\u2064/g;
/** Written with a space at each side when they are between two things. */
const SPACED = /^(?:[=≠<>≤≥≪≫≈≃≅≡∼~∝+−±∓×÷∗⋅·∪∩∈∉⊂⊆⊃⊇→←↔⇒⇐⇔↦∧∨∣-]|:=|<=|>=|==|!=)$/u;
/** A fraction can be next to these and mean the same. */
const APART = /^(?:[=≠<>≤≥≪≫≈≃≅≡∼~∝+−±∓∪∩∈∉⊂⊆⊃⊇→←↔⇒⇐⇔↦∧∨,;:|()[\]{}-]|:=|<=|>=|==|!=)$/u;
const OPENS = /^[([{⟨⌊⌈]$/u;

/** A `math` element as pieces of one line: `x2` with its 2 raised, `(a + b)/c`, `√(x + 1)`. Throws `UnsupportedMath` when that would not do. */
export const formulaRuns = (math: Element): Run[] => rowOf(childElements(math)).pieces.map((piece) => ({ ...piece, silent: false }));

function partOf(element: Element): Part {
  const name = nameOf(element);
  const inside = childElements(element);
  const only = (count: number): Part[] => {
    if (inside.length !== count) throw new UnsupportedMath(`its ${name} does not have ${count} parts`);
    return inside.map(partOf);
  };
  if (ROWS.has(name)) return rowOf(inside);
  switch (name) {
    // The first is what is seen, and the others say the same in other ways.
    case "semantics":
      return rowOf(inside.slice(0, 1));
    case "mi":
    case "mn":
    case "mo":
    case "mtext": {
      if (inside.length) throw new UnsupportedMath(`it has ${nameOf(inside[0]!)}`);
      const text = cleanText(element.children.map((child) => (isText(child) ? child.data : "")).join("")).replace(UNSEEN, "").replace(UNSEEN_PLUS, "+");
      if (!text) return name === "mtext" ? SPACE : { pieces: [], kind: "space" };
      // A sign that is a word, such as "and" or "mod", is written as one.
      const kind = name === "mo" && /^\p{L}{2,}$/u.test(text) ? "text" : ({ mi: "name", mn: "number", mo: "operator", mtext: "text" } as const)[name];
      return { pieces: [{ text }], kind };
    }
    case "mspace":
      return Number.parseFloat(element.attribs.width ?? "0") > 0 || /^(?!neg).*space$/.test(element.attribs.width ?? "") ? SPACE : { pieces: [], kind: "space" };
    case "msub":
    case "msup": {
      const [base, script] = only(2);
      const type = name === "msub" ? "sub" : "sup";
      return { pieces: [...baseOf(base!, type), ...scripted(script!, type)], kind: "whole" };
    }
    case "msubsup": {
      const [base, low, high] = only(3);
      return { pieces: [...baseOf(base!, "sub", "sup"), ...scripted(low!, "sub"), ...scripted(high!, "sup")], kind: "whole" };
    }
    case "mfrac": {
      // Without its line it is not a division.
      if (Number.parseFloat(element.attribs.linethickness ?? "1") === 0) throw new UnsupportedMath("it has a fraction with no line");
      const [over, under] = only(2);
      return { pieces: [...enclosed(over!), { text: "/" }, ...enclosed(under!)], kind: "fraction" };
    }
    case "msqrt":
      return { pieces: [{ text: "√" }, ...enclosed(rowOf(inside))], kind: "root" };
    case "mroot": {
      const [base, index] = only(2);
      return { pieces: [...scripted(index!, "sup"), { text: "√" }, ...enclosed(base!)], kind: "root" };
    }
    default:
      throw new UnsupportedMath(`it has ${name}`);
  }
}

const SPACE: Part = { pieces: [{ text: " " }], kind: "space" };

/** A text that nothing in it can take apart. */
const ONE_WORD = /^(?:[\p{L}\p{M}\p{N}]+|\p{N}+[.,]\p{N}+)$/u;

/** With brackets, unless it is one thing already. */
function enclosed(part: Part, always = false): Piece[] {
  if (!part.pieces.length || part.kind === "space") throw new UnsupportedMath("a part of it is empty");
  const isOne = part.kind === "text" ? part.pieces.every(({ text }) => ONE_WORD.test(text)) : part.kind !== "row" && part.kind !== "fraction";
  if (!always && isOne) return part.pieces;
  return [{ text: "(" }, ...part.pieces, { text: ")" }];
}

/** What a script goes on. One of a root, or of something that ends in a script of the same type, would seem to be of its last piece. */
const baseOf = (part: Part, ...scripts: Script["type"][]): Piece[] => enclosed(part, part.kind === "root" || scripts.some((script) => part.pieces.at(-1)?.script === script));

/** Without the spaces around its signs, which would take it apart from what it goes with. */
function scripted(part: Part, script: Script["type"]): Piece[] {
  if (part.pieces.some((piece) => piece.script)) throw new UnsupportedMath("it has a script inside another");
  return part.pieces.map(({ text }) => ({ text: text === " " ? text : text.trim(), script }));
}

function rowOf(elements: Element[]): Part {
  const parts = elements.map(partOf).filter(({ pieces }) => pieces.length);
  if (parts.length === 1) return parts[0]!;
  if (!parts.length) return { pieces: [], kind: "row" };
  const pieces: Piece[] = [];
  // One at a time: a book can have more than fit in the arguments of a call.
  const add = (more: Piece[]) => more.forEach((piece) => void pieces.push(piece));
  const textOfPart = (part: Part | undefined) => (part?.kind === "operator" ? part.pieces[0]!.text : undefined);
  parts.forEach((part, i) => {
    const [previous, next] = [parts[i - 1], parts[i + 1]];
    const [before, sign, after] = [previous, part, next].map(textOfPart);
    if (sign !== undefined) {
      // At the start, or after another sign, it belongs to what follows, as in "−x".
      const between = previous && next && (before === undefined || /^[)\]}⟩⌋⌉!′]$/u.test(before));
      if (between && SPACED.test(sign)) pieces.push({ text: ` ${sign} ` });
      else if (previous?.kind === "text" && OPENS.test(sign)) pieces.push({ text: ` ${sign}` });
      else pieces.push({ text: next && /^[,;]$/.test(sign) ? `${sign} ` : sign });
      return;
    }
    const alone = (one: Part | undefined, text: string | undefined) => !one || (text !== undefined && APART.test(text));
    if (part.kind === "fraction" && !(alone(previous, before) && alone(next, after))) add(enclosed(part));
    else {
      if (previous && needsSpace(previous, part)) pieces.push({ text: " " });
      add(part.pieces);
    }
  });
  const isBracketed = OPENS.test(textOfPart(parts[0]) ?? "") && /^[)\]}⟩⌋⌉]$/u.test(textOfPart(parts.at(-1)) ?? "") && parts.slice(1, -1).every((part) => !/^[()[\]{}⟨⟩⌊⌋⌈⌉]$/u.test(textOfPart(part) ?? ""));
  return { pieces, kind: isBracketed ? "whole" : "row" };
}

/** Between two things that would be read as one, or as something else, if they touched. */
function needsSpace(before: Part, after: Part): boolean {
  const [end, start] = [before.pieces.at(-1)!, after.pieces[0]!];
  if (before.kind === "operator") return after.kind === "text" && /^[)\]}]$/.test(end.text);
  // The index of a root would be a power of what comes before it, and what follows a root would be in it.
  if (start.script || before.kind === "root") return true;
  if (/\d$/.test(end.text) && !end.script && /^\d/.test(start.text)) return true;
  const long = (part: Part, piece: Piece) => part.kind === "text" || (part.kind === "name" && [...piece.text].length > 1);
  return long(before, end) || long(after, start) || (after.kind === "number" && before.kind === "name");
}
