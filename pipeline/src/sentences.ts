/** Abbreviations in the middle of a sentence more often than at its end, so their full stop does not end a sentence. */
const ABBREVIATIONS = new Set("m mm mr mrs ms messrs mme mlle dr prof rev hon st mt gen col capt lieut lt sgt jr sr ph.d e.g i.e cf viz vs".split(" "));
const BEFORE_NUMBER = new Set("no nos p pp vol vols ch chap fig figs".split(" "));
const HEADING_NUMBER = /^((?i:chapter|book|part|section|act|scene|canto|letter|volume)\s+)?(\d+(\.\d+)*|[IVXLC]+)$/;
const ENDING = /[.!?…]+["'”’»)\]]*(?=\s)/gu;

/** Splits a block of readable text into `[start, end)` ranges. Pieces with nothing to say aloud are left out. */
export function splitSentences(text: string): [start: number, end: number][] {
  const sentences: [number, number][] = [];
  let start = 0;
  for (const match of text.matchAll(ENDING)) {
    const end = match.index + match[0].length;
    const next = text.slice(end, end + 50).replace(/^[\s"'“‘«([—–-]+/u, "");
    const isEnd = next && !/^[\p{Ll}.…]/u.test(next) && speaks(text.slice(start, end)) && !(match[0] === "." && isAbbreviated(text.slice(start, match.index), next));
    if (!isEnd) continue;
    sentences.push([start, end]);
    start = end + 1;
  }
  if (speaks(text.slice(start))) sentences.push([start, text.length]);
  else if (sentences.length) sentences.at(-1)![1] = text.length;
  return sentences;
}

const speaks = (text: string): boolean => /[\p{L}\p{N}]/u.test(text);

/** Whether a full stop after `before` is part of an abbreviation, an initial or a heading's number. */
function isAbbreviated(before: string, next: string): boolean {
  const word = /[\p{L}\p{N}.]+$/u.exec(before)?.[0] ?? "";
  if (ABBREVIATIONS.has(word.toLowerCase())) return true;
  if (/^(\p{Lu}\.)*\p{Lu}$/u.test(word) && word !== "I") return true;
  if (BEFORE_NUMBER.has(word.toLowerCase()) && /^\p{N}/u.test(next)) return true;
  return HEADING_NUMBER.test(before);
}
