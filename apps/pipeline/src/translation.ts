import { createHash } from "node:crypto";
import { countWords, wordsIn, type Book, type Section, type Sentence } from "./book.ts";
import { Refusal, UnusableAnswer, type ContextualTranslation, type Progress, type Tokens, type Translated, type Translator } from "./ports.ts";

/** Goes up when what is asked changes so much that what was answered before should be asked again. */
const VERSION = 1;
/** About how many words of the text go in one request: what is lost if it is cut short. */
const REQUEST_WORDS = 300;
/** How many sentences before the first one of a request are given, to understand it. */
const CONTEXT = 3;
/** How many times a sentence is asked for, at most, while the answer does not fit it. */
const TRIES = 3;

/** Words that may be left without a meaning of their own, in English. Any other one that is left out is asked for again. */
const EMPTY_WORDS = new Set("a an the to of do does did is am are was were be been being has have had will would shall as than that it there s".split(" "));

type Asked = Sentence & { key: string; words: string[]; chapter: Section; before: string[] };
/** What an answer got right for a sentence, and the words that it left without the meaning they should have. */
type Checked = { meaning: ContextualTranslation; missing: string[] };

export type TranslationRun = {
  /** Of the sentence at a position. Undefined when the model gave none that fits. */
  meaning(at: number): ContextualTranslation | undefined;
  /** The sentences that are not complete: without a translation at all, or with words that have none. */
  incomplete: { chapter: Section; text: string; missing: string[] | undefined }[];
  requests: number;
  tokens: Tokens;
};

type Job = {
  book: Pick<Book, "fingerprint" | "title" | "authors">;
  chapters: Section[];
  /** BCP 47, of the text and of the translations. */
  language: string;
  translationLanguage: string;
  translator: Translator;
  progress: Progress;
  /** Told before the first request, and then as sentences are done. */
  onStart(left: number): void;
  onProgress(done: number, of: number): void;
};

/** Translates the sentences of some chapters in context, and their words. What was already translated is not asked again. */
export async function translate({ book, chapters, language, translationLanguage, translator, progress, onStart, onProgress }: Job): Promise<TranslationRun> {
  const meanings = new Map<number, ContextualTranslation>();
  const result: TranslationRun = { meaning: (at) => meanings.get(at), incomplete: [], requests: 0, tokens: { input: 0, output: 0 } };
  const left: Asked[] = [];
  for (const chapter of chapters) {
    const sentences = chapter.blocks.flat();
    for (const [i, { at, text }] of sentences.entries()) {
      const key = createHash("sha256").update(JSON.stringify([VERSION, translator.id, language, translationLanguage, at, text])).digest("hex");
      const saved = await progress.loadTranslation(book.fingerprint, key);
      if (saved) {
        meanings.set(at, saved);
        const missing = missingIn(saved, wordsOf(text), language);
        if (missing.length) result.incomplete.push({ chapter, text, missing });
      } else left.push({ at, text, key, chapter, words: wordsOf(text), before: sentences.slice(Math.max(i - CONTEXT, 0), i).map((one) => one.text) });
    }
  }
  if (!left.length) return result;

  await translator.check();
  onStart(left.length);
  let done = 0;
  for (const request of requestsOf(left)) {
    const best = new Map<Asked, Checked>();
    let pending = request;
    let failure = "";
    const keep = async (sentence: Asked, { meaning, missing }: Checked) => {
      await progress.saveTranslation(book.fingerprint, sentence.key, meaning);
      meanings.set(sentence.at, meaning);
      if (missing.length) result.incomplete.push({ chapter: sentence.chapter, text: sentence.text, missing });
      onProgress(++done, left.length);
    };
    for (let tries = 0; tries < TRIES && pending.length; tries++) {
      const [first] = pending as [Asked];
      let answers: (Translated | undefined)[];
      result.requests++;
      try {
        const answered = await translator.translate({
          book: `${book.title}, by ${book.authors.join(", ")}`,
          chapter: first.chapter.title,
          from: language,
          into: translationLanguage,
          before: first.before,
          sentences: pending.map(({ text, words }) => ({ text, words })),
        });
        add(result.tokens, answered.tokens);
        answers = answered.sentences;
      } catch (error) {
        if (!(error instanceof UnusableAnswer)) throw error;
        add(result.tokens, error.tokens);
        failure = error.message;
        continue;
      }
      const again: Asked[] = [];
      for (const [i, sentence] of pending.entries()) {
        const one = answers[i];
        const checked = one && against(one, sentence.words, language);
        const before = best.get(sentence);
        if (checked && (!before || checked.missing.length < before.missing.length)) best.set(sentence, checked);
        // What is complete is saved at once: the next request may be the one that reaches the limit.
        if (checked && !checked.missing.length) await keep(sentence, checked);
        else again.push(sentence);
      }
      pending = again;
    }
    if (pending.length === request.length && !best.size) {
      throw new Refusal(`The language model gave no translation that could be used${failure ? `: ${failure}` : "."}`);
    }
    for (const sentence of pending) {
      const checked = best.get(sentence);
      if (checked) await keep(sentence, checked);
      else {
        result.incomplete.push({ chapter: sentence.chapter, text: sentence.text, missing: undefined });
        onProgress(++done, left.length);
      }
    }
  }
  return result;
}

const add = (total: Tokens, { input, output }: Tokens): void => {
  total.input += input;
  total.output += output;
};

const wordsOf = (text: string): string[] => {
  const characters = [...text];
  return wordsIn(text).map(({ from, to }) => characters.slice(from, to).join(""));
};

/** Consecutive sentences of one chapter. */
function requestsOf(sentences: Asked[]): Asked[][] {
  const requests: Asked[][] = [];
  let words = 0;
  for (const sentence of sentences) {
    const last = requests.at(-1);
    const length = countWords(sentence.text);
    if (last && last[0]!.chapter === sentence.chapter && words + length <= REQUEST_WORDS) last.push(sentence);
    else {
      requests.push([sentence]);
      words = 0;
    }
    words += length;
  }
  return requests;
}

/** Words as they are compared: the model may change the case, the apostrophes or the punctuation. */
const plain = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");

/** Keeps the entries that are about words of the sentence, each word only once. */
function against({ translation, entries }: Translated, words: string[], language: string): Checked {
  const taken = new Set<number>();
  const wordTranslations: ContextualTranslation["wordTranslations"] = [];
  for (const { words: numbers, text, translation: meaning, pronunciation: ipa } of entries) {
    const indexes = [...new Set(numbers)].sort((a, b) => a - b);
    const pronunciation = ipa.trim().replace(/^[/[]+|[/\]]+$/g, "");
    if (!indexes.length || indexes.some((i) => i >= words.length || taken.has(i))) continue;
    // Says which words it meant, which the numbers alone would not.
    if (plain(indexes.map((i) => words[i]).join("")) !== plain(text)) continue;
    if (!meaning.trim() || !pronunciation || /[/\d]/.test(pronunciation)) continue;
    for (const i of indexes) taken.add(i);
    wordTranslations.push({ words: indexes, translation: meaning.trim(), pronunciation });
  }
  wordTranslations.sort((a, b) => a.words[0]! - b.words[0]!);
  const meaning = { translation: translation.trim(), wordTranslations };
  return { meaning, missing: missingIn(meaning, words, language) };
}

/** The words that carry meaning and have none. Only in English is it known which ones may have none. */
function missingIn({ wordTranslations }: ContextualTranslation, words: string[], language: string): string[] {
  if (!/^en(-|$)/.test(language)) return [];
  const taken = new Set(wordTranslations.flatMap((entry) => entry.words));
  return words.filter((word, i) => !taken.has(i) && !EMPTY_WORDS.has(word.toLowerCase()));
}
