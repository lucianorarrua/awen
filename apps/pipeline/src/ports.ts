import type { Book } from "./book.ts";

/** Reads a file into its text, in reading order. */
export interface BookReader {
  /** Rejects with `UnreadableBook` when the file cannot become a Book. */
  read(path: string): Promise<BookContent>;
}

export type BookContent = {
  title: string;
  /** BCP 47, empty when the file does not say. */
  language: string;
  /** Together they hold the whole text exactly once, in reading order. */
  sections: SectionContent[];
};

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
