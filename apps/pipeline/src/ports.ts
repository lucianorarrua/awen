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
export type ToNarrate = { text: string; words: Range[] };
export type Range = { from: number; to: number };

/** One sentence as it was said, with the silence around it. Everything is counted in samples from its start. */
export type Passage = {
  /** One channel. */
  samples: Int16Array;
  spoken: Range;
  /** One for each word, undefined when it is not known where it was said. */
  words: (Range | undefined)[];
};

/** Turns one channel of samples into a file. */
export type Encode = (samples: AsyncIterable<Int16Array>, sampleRate: number) => Promise<Buffer>;

/** Something that a person can solve. The message tells them how. */
export class Refusal extends Error {}

/** Keeps what has been worked out and decided about each Book between runs. */
export interface Progress {
  saveBook(book: Book): Promise<void>;
  /** Undefined when nothing was chosen yet. Rejects with `UnreadableChoice` rather than losing a decision. */
  loadChoice(fingerprint: string): Promise<Choice | undefined>;
  saveChoice(fingerprint: string, choice: Choice): Promise<void>;
}

/** What the person decided about each section that has something to read. */
export type Choice = { title: string; start: number; end: number; narrate: boolean }[];

export class UnreadableChoice extends Error {
  /** @param place where a person can find it */
  constructor(place: string) {
    super(place);
  }
}
