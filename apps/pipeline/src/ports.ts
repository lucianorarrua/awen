import type { Book } from "./book.ts";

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
};

export type Image = { data: Buffer; type: "jpg" | "png" | "gif" | "webp" };

export type SectionContent = {
  title: string;
  /** Whether to propose narrating it. */
  narrate: boolean;
  /** One per paragraph, heading, list item and so on. */
  blocks: Run[][];
  unread: Unread;
};

/** A piece of a block. Silent text belongs to the Book but is never narrated. */
export type Run = { text: string; silent: boolean };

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
export type ToNarrate = { text: string; words: Range[]; /** The last one of its paragraph, heading and so on. */ endsBlock: boolean };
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
  chapters: { start: number; narrator: string; decoder: Decoder }[];
};

/** Turns one channel of samples into a file. */
export type Encode = (samples: AsyncIterable<Int16Array>, sampleRate: number) => Promise<Buffer>;

/** Something that a person can solve. The message tells them how. */
export class Refusal extends Error {}

/** The model did not manage to say a text, and may with another seed. */
export class Unsayable extends Refusal {
  readonly reason: string;
  readonly where: string;
  /** @param where which sentence it was and what was tried, such as " of chapter 2 in 3 tries" */
  constructor(reason: string, where = "") {
    super(`The voice model could not say a sentence${where}: ${reason}`);
    this.reason = reason;
    this.where = where;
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

/** Keeps what has been worked out and decided about each Book between runs. */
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
  /** What a transcriber heard in a saved passage, so that it listens only once. */
  loadHeard(fingerprint: string, key: string, transcriber: string): Promise<string | undefined>;
  saveHeard(fingerprint: string, key: string, transcriber: string, text: string): Promise<void>;
}

/** What the person decided about each section that has something to read. */
export type Choice = { title: string; start: number; end: number; narrate: boolean }[];

/** A decision that was saved and cannot be read back. */
export class UnreadableChoice extends Error {
  /** @param place where a person can find it */
  constructor(place: string) {
    super(place);
  }
}
