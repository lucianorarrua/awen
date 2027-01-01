import { createHash } from "node:crypto";
import { countWords, wordsIn, type Book, type Section, type Sentence } from "./book.ts";
import { nowhereToSave, Refusal, Unavailable, UnusableAnswer, type ContextualTranslation, type Progress, type SavedTranslation, type Tokens, type Translated, type Translator, type WordTranslation } from "./ports.ts";

/** Goes up when what is asked changes so much that what was answered before should be asked again. */
const VERSION = 1;
/** About how many words of the text go in one request: what is lost if it is cut short. */
const REQUEST_WORDS = 300;
/** How many sentences before one are given, to understand it, when the request does not have them. */
const CONTEXT = 3;
/** How many answers a sentence gets, at most, while none fits it whole. */
const TRIES = 3;
/** How many requests the sentences of one may end up taking, split and asked again. */
const REQUESTS = 10;
/** How many requests in a row may give nothing that can be used, in one batch or in several, before no more is asked. */
const WASTED = 20;
/** How many requests in a row may fail for something that may pass, such as the network, before no more is asked. */
const FAILED = 2;

/** Words that may be left without a meaning of their own, in English. Any other one that is left out is asked for again. */
const EMPTY_WORDS = new Set("a an the to do does did is am are was were be been being has have had will would shall it there s".split(" "));

/** What an answer got right for a sentence, and the words that it left without the meaning they should have. */
type Checked = { translation: ContextualTranslation; missing: string[] };
type Asked = Sentence & {
  key: string;
  words: string[];
  chapter: Section;
  /** The sentences just before it in the chapter, the closest one last. */
  before: Asked[];
  /** How many answers it got, and the best of them. */
  tries: number;
  best: Checked | undefined;
  /** An earlier run asked for it, and did not complete it. */
  retried: boolean;
  /** The last request that carried it got no answer, perhaps because of what it says. */
  refused: boolean;
  /** The requests of its batch ran out before its turn, and it never had one. */
  skipped: boolean;
};

/** What was asked in a run, and what it could not complete. */
export type TranslationRun = {
  requests: number;
  tokens: Tokens;
  /** The chapters with sentences that did not have their turn. */
  unfinished: Set<Section>;
  /** The sentences that are not complete, without a translation at all or with words that have none, of the chapters that were gone through. */
  incomplete: { chapter: Section; text: string; missing: string[] | undefined }[];
};

/** `words` is how many were asked for, and zero when nothing was or it was cut short. After a `final` failure nothing more is asked in the run. */
export type ChapterTranslated = { words: number; failure?: { error: unknown; final: boolean } };

export type Translating = {
  /** The sentences still to be asked for when the run started. */
  left: Sentence[];
  /** Asks for what is left of a chapter, unless a final failure came before. */
  chapter(chapter: Section): Promise<ChapterTranslated>;
  /** Of the sentence at a position. Undefined when there is none that fits. */
  translationOf(at: number): ContextualTranslation | undefined;
  /** How many were made up to now. */
  readonly requests: number;
  /** What was asked up to now. Goes through every sentence, so it is for the end. */
  report(): TranslationRun;
};

type Job = {
  book: Pick<Book, "fingerprint" | "title" | "authors">;
  chapters: Section[];
  /** BCP 47, of the text and of the translations. */
  language: string;
  translationLanguage: string;
  translator: Translator;
  progress: Progress;
  /** Told as sentences are done, counting those of every chapter. */
  onProgress(done: number, of: number): void;
};

/** What is left of the chapter cannot be asked for now. */
class CutShort extends Error {
  readonly failure: { error: unknown; final: boolean };
  constructor(error: unknown, final: boolean) {
    super();
    this.failure = { error, final };
  }
}

/**
 * Translates the sentences of some chapters in context, and their words, one chapter at a time. What was already translated is
 * not asked again. A failure of the language model ends the translating of a chapter or of all of them, and never rejects.
 */
export async function translating({ book, chapters, language, translationLanguage, translator, progress, onProgress }: Job): Promise<Translating> {
  const all: Asked[] = [];
  const left = new Map<Section, Asked[]>();
  for (const chapter of chapters) {
    const first = all.length;
    for (const { at, text } of chapter.blocks.flat()) {
      const key = createHash("sha256").update(JSON.stringify([VERSION, translator.id, language, translationLanguage, at, text])).digest("hex");
      const words = wordsOf(text);
      const saved = await progress.loadTranslation(book.fingerprint, key);
      const translated = saved?.translation === undefined ? undefined : saved;
      const best = translated && checked(translated.translation, translated.wordTranslations ?? [], words, language);
      const refused = saved?.translation === undefined && saved?.refused === true;
      const sentence: Asked = { at, text, key, chapter, words, before: all.slice(Math.max(all.length - CONTEXT, first)), tries: translated?.tries ?? 0, best, retried: saved !== undefined, refused, skipped: false };
      all.push(sentence);
      if (translated && translated.tries === undefined) continue;
      const others = left.get(chapter);
      if (others) others.push(sentence);
      else left.set(chapter, [sentence]);
    }
  }
  const asking = [...left.values()].flat();
  const sentenceAt = new Map(all.map((sentence) => [sentence.at, sentence]));

  let requests = 0;
  const tokens: Tokens = { input: 0, output: 0 };
  let failure = "";
  let stopped = false;
  let done = 0;
  /** How many requests in a row, up to the last one, failed for something that may pass. */
  let failed = 0;
  /**
   * How many requests in a row, up to the last one, gave nothing that can be used. Those of sentences that earlier runs asked
   * for are apart: many refused ones would otherwise keep the rest of the Book from its turn, run after run.
   */
  const wasted = { first: 0, retried: 0 };
  /** Ends the translating for good. */
  const stop = (error: unknown) => {
    stopped = true;
    return new CutShort(error, true);
  };
  const nothing = () => new Refusal(`The language model gave no translation that could be used${failure ? `: ${failure}` : "."}`);

  /** What was answered for some sentences. Undefined when the request got no answer that can be used. */
  const ask = async (sentences: Asked[]): Promise<(Translated | undefined)[] | undefined> => {
    requests++;
    try {
      const answered = await translator.translate({
        book: book.authors.length ? `${book.title}, by ${book.authors.join(", ")}` : book.title,
        chapter: sentences[0]!.chapter.title,
        from: language,
        into: translationLanguage,
        sentences: sentences.map(({ text, words, before }, i) => ({
          text,
          words,
          // One that got no answer would keep those that follow it from getting theirs.
          before: i && before.at(-1) === sentences[i - 1] ? [] : before.filter(({ refused }) => !refused).map((one) => one.text),
        })),
      });
      failed = 0;
      add(tokens, answered.tokens);
      return answered.sentences;
    } catch (error) {
      if (!(error instanceof UnusableAnswer)) throw error instanceof Unavailable || ++failed === FAILED ? stop(error) : new CutShort(error, false);
      failed = 0;
      add(tokens, error.tokens);
      failure = error.message;
      return undefined;
    }
  };

  /** Whatever keeps one from being saved would lose the next ones too, after paying for them. The voice does not need them. */
  const save = (sentence: Asked, translation: SavedTranslation) =>
    progress.saveTranslation(book.fingerprint, sentence.key, translation).catch((error: unknown) => {
      throw nowhereToSave(error) ? error : stop(error);
    });
  /** It had its turn, so in the next run those that did not go first. */
  const saveWithout = async (sentence: Asked) => {
    if (!sentence.best) await save(sentence, { refused: sentence.refused });
  };

  /** All of them were asked for by an earlier run, or none. */
  async function askFor(batch: Asked[]): Promise<void> {
    const turn = batch[0]!.retried ? "retried" : "first";
    let groups = [batch];
    let again: Asked[] = [];
    for (let asked = 0; asked < REQUESTS && wasted[turn] < WASTED; asked++) {
      // Words that are missing wait until every sentence had its turn.
      if (!groups.length && again.length) [groups, again] = [[again], []];
      const group = groups.shift();
      if (!group) break;
      const answers = await ask(group);
      for (const sentence of group) sentence.refused = !answers;
      let useful = false;
      if (!answers) {
        // The same request would fail the same way. The first half goes first, so what is wrong in it is known by the second.
        const half = Math.ceil(group.length / 2);
        if (group.length > 1) groups.unshift(group.slice(0, half), group.slice(half));
        else {
          await saveWithout(group[0]!);
          onProgress(++done, asking.length);
        }
      } else {
        for (const [i, sentence] of group.entries()) {
          const answer = answers[i];
          const found = answer && checkedAgainst(answer, sentence.words, language);
          if (found) useful = true;
          if (found && (!sentence.best || found.missing.length < sentence.best.missing.length)) sentence.best = found;
          const { best } = sentence;
          const finished = ++sentence.tries >= TRIES || best?.missing.length === 0;
          // Saved at once, complete or not: the next request may be the one that reaches the limit.
          if (best) await save(sentence, finished ? best.translation : { ...best.translation, tries: sentence.tries });
          else await saveWithout(sentence);
          if (finished) onProgress(++done, asking.length);
          else again.push(sentence);
        }
      }
      if (useful) [wasted[turn], failure] = [0, ""];
      else if (++wasted[turn] === WASTED && turn === "first") throw stop(nothing());
    }
    for (const sentence of groups.flat()) sentence.skipped = !sentence.retried;
    for (const _ of [...groups.flat(), ...again]) onProgress(++done, asking.length);
  }

  return {
    left: asking,
    async chapter(chapter) {
      const sentences = left.get(chapter);
      if (!sentences || stopped) return { words: 0 };
      const before = requests;
      try {
        // Those that never had their turn go first, so that what is always refused cannot use up their requests.
        for (const retried of [false, true]) for (const batch of batchesOf(sentences.filter((one) => one.retried === retried))) await askFor(batch);
      } catch (error) {
        if (error instanceof CutShort) return { words: 0, failure: error.failure };
        throw error;
      }
      left.delete(chapter);
      const words = requests > before ? sentences.reduce((sum, { words }) => sum + words.length, 0) : 0;
      // Every sentence had its turn, and not one of the run has a translation.
      return !left.size && !all.some(({ best }) => best) ? { words, failure: stop(nothing()).failure } : { words };
    },
    translationOf: (at) => sentenceAt.get(at)?.best?.translation,
    get requests() {
      return requests;
    },
    report: () => ({
      requests,
      tokens,
      unfinished: new Set([...left.keys(), ...all.filter(({ skipped }) => skipped).map(({ chapter }) => chapter)]),
      incomplete: all.filter(({ best, chapter }) => !left.has(chapter) && (!best || best.missing.length)).map(({ chapter, text, best }) => ({ chapter, text, missing: best?.missing })),
    }),
  };
}

const add = (total: Tokens, { input, output }: Tokens): void => {
  total.input += input;
  total.output += output;
};

const wordsOf = (text: string): string[] => {
  const characters = [...text];
  return wordsIn(text).map(({ from, to }) => characters.slice(from, to).join(""));
};

/** Splits sentences of one chapter into requests. */
function batchesOf(sentences: Asked[]): Asked[][] {
  const batches: Asked[][] = [];
  let words = 0;
  for (const sentence of sentences) {
    const last = batches.at(-1);
    const length = countWords(sentence.text);
    if (last && words + length <= REQUEST_WORDS) last.push(sentence);
    else {
      batches.push([sentence]);
      words = 0;
    }
    words += length;
  }
  return batches;
}

/** Words as they are compared: the model may change the case, the apostrophes, the punctuation or how a letter is encoded. */
const plain = (text: string): string => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");

/** Keeps the entries that are about words of the sentence, each word only once. */
function checkedAgainst({ translation, entries }: Translated, words: string[], language: string): Checked {
  const taken = new Set<number>();
  const wordTranslations: WordTranslation[] = [];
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
  return checked(translation.trim(), wordTranslations, words, language);
}

/** A list with nothing in it would say that no word has a meaning of its own, so it is left out when some should. */
function checked(translation: string, wordTranslations: WordTranslation[], words: string[], language: string): Checked {
  const missing = missingIn(wordTranslations, words, language);
  return { translation: !wordTranslations.length && missing.length ? { translation } : { translation, wordTranslations }, missing };
}

/** The words that carry meaning and have none. Only in English is it known which ones may have none. */
function missingIn(wordTranslations: WordTranslation[], words: string[], language: string): string[] {
  if (!/^en(-|$)/.test(language)) return [];
  const taken = new Set(wordTranslations.flatMap((entry) => entry.words));
  return words.filter((word, i) => !taken.has(i) && !EMPTY_WORDS.has(word.toLowerCase()));
}
