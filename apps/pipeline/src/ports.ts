import type { Book } from "./book.ts";
import type { Difference } from "./comparison.ts";

/** Reads a file into its text, in reading order. */
export interface BookReader {
  /** Rejects with `UnreadableBook` when the file cannot become a Book. */
  read(path: string): Promise<BookContent>;
}

export type BookContent = {
  title: string;
  authors: string[];
  /** As the file says it, which may not be a valid BCP 47 tag. Empty when it does not say. */
  language: string;
  /** Together they hold the whole text exactly once, in reading order. */
  sections: SectionContent[];
  /** Read only when asked for. Undefined when there is none, or none that can be used. */
  cover(): Promise<Image | undefined>;
  /** What the `source` of a picture names. Rejects with `UnusableImage` when there is no image there that can be shown. */
  image(source: string): Promise<Image>;
};

export type Image = { data: Buffer; type: "jpg" | "png" | "gif" | "webp" };

/** One image cannot be shown, which is no reason to stop. The message says why, to follow its name. */
export class UnusableImage extends Error {}

/** What prepares images failed, and not the image, so another run may do better. The message says what happened. */
export class UnpreparedImage extends Error {}

export type SectionContent = {
  title: string;
  /** Whether to propose narrating it. */
  narrate: boolean;
  /** One per paragraph, heading, list item and so on. */
  blocks: Run[][];
  /** What is shown outside them, in order, with the index of the block that each one comes before. */
  between: { before: number; shown: Illustration }[];
  unread: Unread;
};

/** A piece of a block. Silent text belongs to the Book but is never narrated. */
export type Run = {
  text: string;
  silent: boolean;
  script?: Script["type"];
  /** What is shown at this point. Then `text` is empty, so that nothing that is worked out from the text can change. */
  shown?: Picture | Formula;
};

/** A raised or lowered piece of a text, in characters (code points). */
export type Script = Range & { type: "sub" | "sup" };
/** Text that is shown and never read aloud. */
export type Line = { text: string; scripts?: Script[] };

/** What a Book shows and does not say. */
export type Illustration = Picture | Table | Formula | LoneCaption;
export type Picture = {
  type: "image";
  /** Where the image is, for `BookContent.image`. Undefined for a drawing that is not in a file that can be shown. */
  source: string | undefined;
  /** It is a formula, as `isFormulaImage` tells. */
  formula: boolean;
  description?: string;
  caption?: Line;
};
/** The caption of a figure that shows nothing that could take it, such as one with only text. No package has it. */
export type LoneCaption = { type: "caption"; caption: Line };
export type Table = { type: "table"; rows: { cells: Cell[] }[]; caption?: Line };
/** `columns` and `rows` are how many it takes, when more than one. */
export type Cell = Line & { header?: true; columns?: number; rows?: number };
/** A formula written as text. Without a line, `unsupported` says what keeps it from being one. */
export type Formula = { type: "formula"; caption?: Line } & ({ line: Line; unsupported?: undefined } | { line?: undefined; unsupported: string });

/** How many things a section has that are not read aloud. */
export type Unread = Record<UnreadKind, number>;
export type UnreadKind = (typeof UNREAD_KINDS)[number];
export const UNREAD_KINDS = ["footnotes", "images", "tables", "formulas"] as const;

export type UnreadableReason = "missing" | "folder" | "not-epub" | "protected" | "damaged" | "no-text";

export class UnreadableBook extends Error {
  readonly reason: UnreadableReason;
  constructor(reason: UnreadableReason, detail = "") {
    super(detail);
    this.reason = reason;
  }
}

/** Says the text of a Book aloud, whoever each part belongs to. */
export interface Narration {
  /** How many samples a second of what it says has. */
  readonly sampleRate: number;
  /** Gives one passage for each sentence, in the same order. */
  narrate(sentences: ToNarrate[]): AsyncIterable<Passage>;
}

/** The words are pieces of the text, in characters (code points). */
export type ToNarrate = {
  text: string;
  words: Range[];
  /** Which stretches of the text are readings of formulas. */
  readings?: Range[];
  /** The last one of its paragraph, heading and so on. */
  endsBlock: boolean;
};
export type Range = { from: number; to: number };

/** One sentence as it was said, with the silence around it. Everything is counted in samples from its start. */
export type Passage = {
  /** One channel. */
  samples: Int16Array;
  spoken: Range;
  /** One for each word, undefined when it is not known where it was said. */
  words: (Range | undefined)[];
};

/** The speech model that a `Narration` is made with. */
export interface NarrationModel {
  /** Changes whenever the same request could sound different, so that nothing said before is mistaken for it. */
  readonly id: string;
  /** How many samples a second of what it says has. */
  readonly sampleRate: number;
  readonly voices: readonly Voice[];
  /** Rejects with `Refusal` when it cannot narrate like this, so that a long job fails before it starts. */
  check(language: string, decoder: Decoder): Promise<void>;
  /**
   * One channel. The same request with the same seed is meant to sound the same. Rejects with `Unsayable` when the
   * model works but cannot say this text with this seed.
   */
  say(text: string, how: Saying): Promise<Int16Array>;
  /** Stops whatever it started. Safe to call more than once, also while the program is exiting. */
  close(): void;
}

/** Writes down what is said, to check it against what should have been. */
export interface Transcriber {
  /** Changes whenever it could hear the same sound differently. */
  readonly id: string;
  /** Rejects with `Refusal` when it is not set up, so that a long job fails before it starts. */
  check(): Promise<void>;
  /** What one channel of speech says, in its own spelling. Rejects with `Unheard` when it does not answer with that. */
  transcribe(samples: Int16Array, sampleRate: number): Promise<string>;
  /** Stops whatever it started. Safe to call more than once, also while the program is exiting. */
  close(): void;
}

/** Finds where each word is in what was said. */
export interface Aligner {
  /** Changes whenever it could place the same words elsewhere. */
  readonly id: string;
  /** Rejects with `Refusal` when it is not set up, so that a long job fails before it starts. */
  check(): Promise<void>;
  /**
   * One answer for each clip, in the same order, and undefined for one that it could not work with. Rejects with
   * `Refusal` when it does not answer for all of them.
   */
  align(clips: ToAlign[]): Promise<(WordTimes | undefined)[]>;
  /** Stops whatever it started. Safe to call more than once, also while the program is exiting. */
  close(): void;
}

/** One channel of speech, and each of its words as it is written there, with the signs that touch it. */
export type ToAlign = { samples: Int16Array; sampleRate: number; tokens: string[] };
/** One for each token, in seconds and as the aligner says them, which may overlap. Undefined when it did not find it. */
export type WordTimes = ({ start: number; end: number } | undefined)[];

export type Voice = { name: string; description: string; suggestedFor?: "nonfiction" | "novels" };

/** What turns the model's output into sound: the full one is slightly clearer and about three times slower. */
export type Decoder = (typeof DECODERS)[number];
export const DECODERS = ["small", "full"] as const;

export type Saying = { voice: string; decoder: Decoder; seed: number };

/** What was decided about the voice of a Book, and what each of its generated chapters has. */
export type BookNarration = {
  narrator: string;
  decoder: Decoder;
  /** Chapters are known by where they start in the Book. */
  chapters: ChapterRecord[];
};
/** Who read a chapter, and what it was last saved as, which older versions of awen did not keep. */
export type ChapterRecord = { start: number; narrator: string; decoder: Decoder; key?: string };

/** A chapter read aloud, as a Book Package carries it, except for its Contextual Translations. */
export type NarratedChapter = {
  durationMs: number;
  blocks: { type: "text"; sentences: NarratedSentence[] }[];
  /** Which of its files is the audio. */
  audio: string;
  files: ChapterFile[];
};
/** Times are in milliseconds from the start of the chapter's audio. */
export type NarratedSentence = { at: number; text: string; startMs: number; endMs: number; words: (Range & { startMs?: number; endMs?: number })[] };
/** `path` is where it goes inside the package. It is only read when it is needed: a Book has hundreds of megabytes of them. */
export type ChapterFile = { path: string; read(): Promise<Buffer> };

/** It can be packaged at any time, and what a person should know about it is still known. */
export type FinishedChapter = NarratedChapter & { findings: Findings };
export type Findings = {
  passages: number;
  /** How many of them were said more than once. */
  redone: number;
  /** The passages that were still not heard as written, and where they start in the audio, in seconds. */
  toListen: { at: number; text: string; /** What was to be said, when a formula makes it differ from the text. */ spoken?: string; differences: Difference[] }[];
  words: number;
  /** How many of them have no place in the audio. */
  unplaced: number;
  /** The sentences that the aligner could not work with. */
  unaligned: string[];
};

/** An image as a Book Package carries it. */
export type PreparedImage = Image & ImageDetails;
export type ImageDetails = {
  width: number;
  height: number;
  /** Ink on a plain or transparent ground, whose colors can be changed to those of the page. */
  drawing: boolean;
  /** How many of its pixels each pixel of the original became. */
  scale: number;
};
/** An image that was prepared before. */
export type SavedImage = ImageDetails & { type: Image["type"]; bytes: number; /** Of what is in it, so that two that came out the same are known. */ hash: string; read(): Promise<Buffer> };
/** Makes an image ready to be shown on the phone. Rejects with `UnusableImage` when it cannot be, and with `UnpreparedImage` when that is not its fault. */
export type PrepareImage = (image: Image, formula: boolean) => Promise<PreparedImage>;

/** Makes an image ready for a language model: what it shows on white, with a little room around it, and no larger than it can look at. Rejects as `PrepareImage` does. */
export type FlattenImage = (image: Image) => Promise<Image>;

/** How many bytes will be written in a folder. */
export type Need = { folder: string; bytes: number };

/** How long some work took in earlier runs. */
export type Speed = { ms: number; words: number };

/** Turns one channel of samples into a file. */
export type Encode = (samples: AsyncIterable<Int16Array>, sampleRate: number) => Promise<Buffer>;

/** Something that a person can solve. The message tells them how. */
export class Refusal extends Error {}

/** The model did not manage to say a text, and may with another seed. */
export class Unsayable extends Refusal {
  readonly reason: string;
  /** @param tried what was tried, such as " in 3 tries" */
  constructor(reason: string, tried = "") {
    super(`The voice model could not say a sentence${tried}: ${reason}`);
    this.reason = reason;
  }
}

/** The transcriber answered, and not with what it heard. */
export class Unheard extends Refusal {
  readonly reason: string;
  readonly log: string;
  /** @param sentence what it was listening to, which the transcriber itself does not know */
  constructor(reason: string, log: string, sentence?: string) {
    super(`The transcriber could not hear a sentence: ${reason}${sentence === undefined ? "" : ` (${startOf(sentence)})`}. What it said is in ${log}.`);
    this.reason = reason;
    this.log = log;
  }
}

/** Enough of a sentence to find it. */
export const startOf = (sentence: string): string => `it starts with "${[...sentence.slice(0, 120)].slice(0, 60).join("")}"`;

/**
 * The connection to a language model, which the ports that need one share. It may be a subscription, a paid API or a
 * model on this computer.
 */
export interface LanguageModel {
  /** Changes whenever another model would answer, so that what one said is told apart. */
  readonly id: string;
  /** Where what it is given goes and what that costs, to say before any is sent. */
  readonly notice: string;
  /** Rejects with `Refusal` when it cannot be asked, so that a long job fails before it starts. */
  check(): Promise<void>;
  /**
   * An answer shaped as the schema says, which may still be wrong. Rejects with `UnusableAnswer` when this request got none
   * because of what it carries, with `Unavailable` when no other would get one either, and with anything else when it may
   * have been a passing failure.
   */
  ask(question: Question): Promise<Answer>;
  /** Stops whatever it started. Safe to call more than once, also while the program is exiting. */
  close(): void;
}

export type Question = {
  /** What it has to do, which is the same from one request to the next. */
  instructions: string;
  /** What to do it with. */
  input: string;
  /** What goes with it, each after its name. */
  images?: NamedImage[];
  /** A JSON Schema of the answer. */
  schema: object;
};
export type NamedImage = { name: string; image: Image };
export type Answer = { answer: unknown; tokens: Tokens };
/** What a request used. `input` counts what was cached too. */
export type Tokens = { input: number; output: number };

/** This request got no answer because of what it carries. Others may still get one. */
export class UnusableAnswer extends Error {
  readonly tokens: Tokens;
  constructor(message: string, tokens: Tokens) {
    super(message);
    this.tokens = tokens;
  }
}

/** No other request will get an answer either, until a person does something or a limit renews. */
export class Unavailable extends Refusal {}

/** Translates sentences and their words as they are used in a Book. */
export interface Translator {
  /** Changes whenever another one would answer. */
  readonly id: string;
  /** Where the text goes and what it costs, to say before any is sent. */
  readonly notice: string;
  /** Rejects with `Refusal` when it cannot be asked. */
  check(): Promise<void>;
  /** Rejects as `LanguageModel.ask` does. What it answers still has to be checked against the sentences. */
  translate(passage: ToTranslate): Promise<{ sentences: (Translated | undefined)[]; tokens: Tokens }>;
  close(): void;
}

/** Sentences of one chapter, in order. */
export type ToTranslate = {
  book: string;
  chapter: string;
  /** BCP 47, of the text and of the translations. */
  from: string;
  into: string;
  /** `before` has the sentences just before one, only to understand it. It is empty when the previous one is also here. */
  sentences: { text: string; words: string[]; before: string[] }[];
};

/** What was answered for a sentence. `text` says which words an entry is about, besides their indexes. */
export type Translated = {
  translation: string;
  entries: { words: number[]; text: string; translation: string; pronunciation: string }[];
};

/** The Contextual Translations of a sentence and its words. See `docs/spec/book-package.md`. */
export type ContextualTranslation = {
  translation: string;
  /** A word that is in none has no meaning of its own, or the model gave none. Absent when it gave none for any. */
  wordTranslations?: WordTranslation[];
};
/** `words` are indexes of the sentence's words. */
export type WordTranslation = { words: number[]; translation: string; pronunciation: string };
/**
 * `tries` is how many answers it took so far. Without it, the sentence is finished and is not asked again. Without a
 * translation, it had its turn and got none, `refused` when that was for a request with no answer.
 */
export type SavedTranslation = (ContextualTranslation & { tries?: number }) | { translation?: undefined; refused: boolean };

/** Writes how formulas are read aloud, in English. */
export interface FormulaReader {
  /** Changes whenever another one would answer. */
  readonly id: string;
  /** Where the formulas go and what that costs, to say before any is sent. */
  readonly notice: string;
  /** Rejects with `Refusal` when it cannot be asked. */
  check(): Promise<void>;
  /** Rejects as `LanguageModel.ask` does. What it answers still has to be checked. */
  read(request: ToRead): Promise<{ formulas: (ReadFormula | undefined)[]; tokens: Tokens }>;
  close(): void;
}

/** Formulas of one chapter, in order. Each is an image, as it can be sent, or a line of text, with what is written around it. */
export type ToRead = { book: string; chapter: string; formulas: ({ before: string; after: string } & ({ image: Image; line?: undefined } | { line: Line; image?: undefined }))[] };
/** What was answered for a formula. What `isFormula` denies has no reading. */
export type ReadFormula = { isFormula: boolean; reading: string };
/** What a language model proposed for a formula, so that it is only asked once. Without `isFormula`, it was asked and gave nothing that can be used. */
export type ProposedReading = ReadFormula | { isFormula?: undefined };

/**
 * What a person decided about a formula. `reading` is how it is read in full, and is empty when nobody knows. What is said is
 * that, the notice that it is on screen, or nothing because it is not a formula. The reading stays, in case they change it back.
 */
export type FormulaDecision = { reading: string; say: "reading" | "notice" | "nothing" };
/** By what identifies each formula in its Book. */
export type FormulaDecisions = Readonly<Record<string, FormulaDecision>>;

/** Keeps what has been worked out and decided about each Book between runs, and how long work takes on this computer. */
export interface Progress {
  saveBook(book: Book): Promise<void>;
  /** Undefined when nothing was chosen yet. Rejects with `UnreadableChoice` rather than losing a decision. */
  loadChoice(fingerprint: string): Promise<Choice | undefined>;
  saveChoice(fingerprint: string, choice: Choice): Promise<void>;
  /** Undefined when no Narrator was chosen yet. */
  loadNarration(fingerprint: string): Promise<BookNarration | undefined>;
  saveNarration(fingerprint: string, narration: BookNarration): Promise<void>;
  /** A passage as the model said it, so that it is never asked for twice. Undefined when it was not said yet. */
  loadPassage(fingerprint: string, key: string): Promise<Int16Array | undefined>;
  savePassage(fingerprint: string, key: string, samples: Int16Array, sampleRate: number): Promise<void>;
  /** Whether it was said, without reading it. */
  hasPassage(fingerprint: string, key: string): Promise<boolean>;
  /** What a transcriber heard in a saved passage, so that it listens only once. */
  loadHeard(fingerprint: string, key: string, transcriber: string): Promise<string | undefined>;
  saveHeard(fingerprint: string, key: string, transcriber: string, text: string): Promise<void>;
  /** Where the words of a passage are, so that they are only looked for once. Undefined when they were not yet. */
  loadWordTimes(fingerprint: string, key: string): Promise<WordTimes | undefined>;
  saveWordTimes(fingerprint: string, key: string, times: WordTimes): Promise<void>;
  /** What a sentence means, so that it is only asked once. Undefined when it was not asked yet. */
  loadTranslation(fingerprint: string, key: string): Promise<SavedTranslation | undefined>;
  saveTranslation(fingerprint: string, key: string, translation: SavedTranslation): Promise<void>;
  /** What was decided about the formulas of a Book. Empty when nothing was yet. Rejects with `UnreadableChoice` rather than losing a decision. */
  loadFormulas(fingerprint: string): Promise<FormulaDecisions>;
  saveFormulas(fingerprint: string, decisions: FormulaDecisions): Promise<void>;
  /** What was proposed for a formula. Undefined when it was not asked yet. */
  loadReading(fingerprint: string, key: string): Promise<ProposedReading | undefined>;
  saveReading(fingerprint: string, key: string, reading: ProposedReading): Promise<void>;
  /** A chapter made by an earlier run, or by this one. Undefined when it was not finished, or not all of it is there. */
  loadChapter(fingerprint: string, key: string): Promise<FinishedChapter | undefined>;
  saveChapter(fingerprint: string, key: string, chapter: FinishedChapter): Promise<void>;
  /** An image that was prepared by an earlier run, or by this one. Undefined when it was not, or not all of it is there. */
  loadImage(fingerprint: string, key: string): Promise<SavedImage | undefined>;
  saveImage(fingerprint: string, key: string, image: PreparedImage): Promise<void>;
  /** By what did the work. It is the same for every Book. Empty when nothing was measured yet. */
  loadSpeeds(): Promise<Record<string, Speed>>;
  saveSpeeds(speeds: Record<string, Speed>): Promise<void>;
  /** Rejects with `Refusal` when there is no room to keep that many bytes more, and what will be written elsewhere. */
  checkSpace(bytes: number, elsewhere: Need): Promise<void>;
}

/** Whether an error says that nothing else could be saved either. */
export const nowhereToSave = (error: unknown): boolean => ["ENOSPC", "EDQUOT", "EROFS"].includes((error as NodeJS.ErrnoException | undefined)?.code ?? "");

/** What the person decided about each section that has something to read. */
export type Choice = { title: string; start: number; end: number; narrate: boolean }[];

/** A decision that was saved and cannot be read back. */
export class UnreadableChoice extends Error {
  /** @param place where a person can find it */
  constructor(place: string) {
    super(place);
  }
}
