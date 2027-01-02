import { createHash } from "node:crypto";
import type { Book, Inside, Section } from "./book.ts";
import { IMAGES_VERSION, sizeOf } from "./images.ts";
import { UnpreparedImage, UnusableImage, type Image, type BookContent, type ChapterFile, type Formula, type FormulaDecision, type Illustration, type Line, type Picture, type PrepareImage, type Progress, type SavedImage, type Script, type Table } from "./ports.ts";

/** All the images of a package, in bytes. */
const MOST_BYTES = 500_000_000;
/** How tall the images inside sentences are, in em, and how wide the column that a book draws its formulas for is. Assumptions, from what books do. */
const [INLINE_HEIGHT, COLUMN_WIDTH] = [1.2, 24];
/** How many times one estimate of the size of the text can be the other, when both are right. */
const MOST_APART = 2;
/** No text is smaller than this, in pixels. */
const SMALLEST_EM = 16;

type ImageInFile = { image: string; width: number; height: number; formula?: true; drawing?: true; pixelsPerEm?: number; description?: string };
type Caption = { caption?: string; captionScripts?: Script[] };
export type BlockInFile = ({ type: "image" } & ImageInFile & Caption) | ({ type: "table"; rows: Table["rows"] } & Caption) | ({ type: "formula" } & Line & Caption);
export type SentenceExtras = { scripts?: Script[]; images?: ({ offset: number } & ImageInFile)[]; formulas?: ({ offset: number } & Line)[] };

/** What a chapter shows besides what it says, as a Book Package carries it. */
export type ChapterIllustrations = {
  /** By the position of each sentence. */
  sentences: ReadonlyMap<number, SentenceExtras>;
  /** In order, with the index of the block of text that each one comes before. */
  between: { before: number; block: BlockInFile }[];
  files: ChapterFile[];
};
/** Something that the Book has and its package does not. `what` is a file of the book when it has a name. */
export type LeftOut = { chapter: Section; what: string; reason: string; /** It may be there after another run. */ again?: true };
export type Illustrated = {
  of(chapter: Section): ChapterIllustrations | undefined;
  leftOut: LeftOut[];
  /** How much all the images take, in bytes. */
  bytes: number;
};

type Job = {
  book: Book;
  /** The chapters that will be packaged together, in order. */
  chapters: Section[];
  image: BookContent["image"];
  prepare: PrepareImage;
  progress: Progress;
  /** What the person decided about the formula that is in a file, if anything. */
  decisionOf?: (source: string) => Promise<FormulaDecision | undefined>;
  /** After each image, with how many there are. */
  onProgress?: (done: number, of: number) => void;
};

/** What preparing the images of some chapters will take, before doing it. */
export type Expected = {
  /** The formats of those that no earlier run prepared. */
  types: Set<Image["type"]>;
  /** In bytes, as far as can be told: of those to prepare, what the Book has. */
  room: { toKeep: number; inPackage: number };
};

export async function expectImages({ book, chapters, image, progress, decisionOf }: Pick<Job, "book" | "chapters" | "image" | "progress" | "decisionOf">): Promise<Expected> {
  const types = new Set<Image["type"]>();
  const room = { toKeep: 0, inPackage: 0 };
  const sizes = new Map<string, number>();
  for (const chapter of chapters) {
    const here = new Set<string>();
    for (const shown of allShown(chapter)) {
      if (shown.type !== "image" || shown.source === undefined) continue;
      const { formula } = await decidedFor(shown, decisionOf);
      const name = nameFor(shown.source, formula);
      if (!sizes.has(name)) {
        const found = await look(book.fingerprint, shown.source, formula, { image, progress }).catch(unlessUnusable);
        if (found && !found.saved) {
          types.add(found.original.type);
          room.toKeep += found.original.data.length;
        }
        sizes.set(name, found ? (found.saved?.bytes ?? found.original.data.length) : 0);
      }
      if (!here.has(name)) room.inPackage += sizes.get(name)!;
      here.add(name);
    }
  }
  return { types, room: { ...room, inPackage: Math.min(room.inPackage, MOST_BYTES) } };
}

/** An image as the person left it: one that is not a formula is a picture like any other, and how one is read also describes it when the book does not. */
async function decidedFor(picture: Picture, decisionOf: Job["decisionOf"]): Promise<Picture> {
  const decision = picture.formula && picture.source !== undefined ? await decisionOf?.(picture.source) : undefined;
  if (!decision) return picture;
  const formula = decision.say !== "nothing";
  const description = picture.description ?? (formula ? decision.reading : undefined);
  return { ...picture, formula, ...(description && { description }) };
}

/** The same file can be a formula in one place and not in another, and is prepared for each. */
const nameFor = (source: string, formula: boolean): string => JSON.stringify([source, formula]);

/** Everything that some chapters show, with their images prepared. One that cannot be shown is left out, and never stops the rest. */
export async function illustrating({ book, chapters, image, prepare, progress, decisionOf, onProgress }: Job): Promise<Illustrated> {
  const leftOut: LeftOut[] = [];
  const made = new Map<Section, ChapterIllustrations>();
  const pictures = chapters.flatMap((chapter) => allShown(chapter).filter((shown) => shown.type === "image"));
  const pixelsPerEm = pictures.length ? await textSize(book.sections, image) : undefined;
  const ready = new Map<string, Promise<SavedImage | UnusableImage | UnpreparedImage>>();
  let [bytes, done] = [0, 0];

  const prepared = (source: string, formula: boolean) => {
    const name = nameFor(source, formula);
    const known = ready.get(name);
    if (known) return known;
    const work = prepareOnce(book.fingerprint, source, formula, { image, prepare, progress });
    ready.set(name, work);
    return work;
  };

  for (const chapter of chapters) {
    const files: ChapterFile[] = [];
    const paths = new Map<string, string>();
    const sentences = new Map<number, SentenceExtras>();
    const between: ChapterIllustrations["between"] = [];
    const leave = (what: string, reason: string, again = false) => void leftOut.push({ chapter, what, reason, ...(again && { again }) });

    /** Undefined when it cannot be shown. */
    const pack = async (picture: Picture, inside: boolean): Promise<ImageInFile | undefined> => {
      const { source, formula, description } = await decidedFor(picture, decisionOf);
      if (source === undefined) return leave("a drawing", "it is not an image in a file, or is an SVG drawing");
      const found = await prepared(source, formula);
      if (found instanceof Error) return leave(source, found.message, found instanceof UnpreparedImage);
      let path = paths.get(found.hash);
      if (!path) {
        if (bytes + found.bytes > MOST_BYTES) return leave(source, `the images of this package would take over ${MOST_BYTES / 1e6} MB`);
        bytes += found.bytes;
        path = `images/${chapter.start}-${files.length + 1}.${found.type}`;
        paths.set(found.hash, path);
        files.push({ path, read: found.read });
      }
      return {
        image: path,
        width: found.width,
        height: found.height,
        ...(formula && { formula: true as const }),
        ...(found.drawing && { drawing: true as const }),
        ...((formula || inside) && pixelsPerEm !== undefined && { pixelsPerEm: Math.round(pixelsPerEm * found.scale * 100) / 100 }),
        ...(description && { description }),
      };
    };
    const write = ({ line, unsupported }: Formula): Line | undefined => line ?? leave("a formula written as text", unsupported!);

    await eachInOrder(
      chapter,
      async (before, shown) => {
        let block: BlockInFile | undefined;
        if (shown.type === "table") block = { type: "table", ...captionOf(shown), rows: shown.rows };
        else if (shown.type === "formula") {
          const line = write(shown);
          block = line && { type: "formula", ...line, ...captionOf(shown) };
        } else if (shown.type === "caption") leave(`a caption, "${shown.caption.text}"`, "its figure has no image, table or formula apart from its text");
        else {
          const packed = await pack(shown, false);
          block = packed && { type: "image", ...packed, ...captionOf(shown) };
          onProgress?.(++done, pictures.length);
        }
        if (block) between.push({ before, block });
      },
      async (at, { scripts, shown }) => {
        const images: SentenceExtras["images"] = [];
        const formulas: SentenceExtras["formulas"] = [];
        for (const { offset, shown: one } of shown) {
          if (one.type === "formula") {
            const line = write(one);
            if (line) formulas.push({ offset, ...line });
            continue;
          }
          const packed = await pack(one, true);
          if (packed) images.push({ offset, ...packed });
          onProgress?.(++done, pictures.length);
        }
        sentences.set(at, { ...(scripts && { scripts }), ...(images.length && { images }), ...(formulas.length && { formulas }) });
      },
    );
    made.set(chapter, { sentences, between, files });
  }
  return { of: (chapter) => made.get(chapter), leftOut, bytes };
}

const captionOf = ({ caption }: Illustration): Caption => ({ ...(caption && { caption: caption.text }), ...(caption?.scripts && { captionScripts: caption.scripts }) });

/** Goes through what a chapter shows in the order it is seen, which is the one its files are numbered in. */
async function eachInOrder(chapter: Section, onBetween: (before: number, shown: Illustration) => Promise<void>, onSentence: (at: number, inside: Inside) => Promise<void>): Promise<void> {
  const { inside, between } = chapter.illustrations;
  let next = 0;
  for (let index = 0; index <= chapter.blocks.length; index++) {
    for (; next < between.length && between[next]!.before === index; next++) await onBetween(index, between[next]!.shown);
    for (const { at } of chapter.blocks[index] ?? []) {
      const found = inside.get(at);
      if (found) await onSentence(at, found);
    }
  }
}

/** Everything that a section shows, in no order that matters. */
const allShown = ({ illustrations: { inside, between } }: Section): Illustration[] => [...between.map(({ shown }) => shown), ...inside.values().flatMap(({ shown }) => shown.map((one) => one.shown))];

/** An image as it goes in a package, from an earlier run when there is one. What went wrong is an answer too, so that it is not tried again in this run. */
async function prepareOnce(fingerprint: string, source: string, formula: boolean, { image, prepare, progress }: Pick<Job, "image" | "prepare" | "progress">): Promise<SavedImage | UnusableImage | UnpreparedImage> {
  try {
    const { original, key, saved } = await look(fingerprint, source, formula, { image, progress });
    if (saved) return saved;
    await progress.saveImage(fingerprint, key, await prepare(original, formula));
    const again = await progress.loadImage(fingerprint, key);
    if (!again) throw new Error("an image that was just saved is not there");
    return again;
  } catch (error) {
    if (error instanceof UnusableImage || error instanceof UnpreparedImage) return error;
    throw error;
  }
}

/** An image of the book, and what an earlier run made of it. */
async function look(fingerprint: string, source: string, formula: boolean, { image, progress }: Pick<Job, "image" | "progress">) {
  const original = await image(source);
  const key = createHash("sha256").update(`${IMAGES_VERSION} ${formula} `).update(original.data).digest("hex");
  return { original, key, saved: await progress.loadImage(fingerprint, key) };
}

/**
 * How many pixels of this Book's images are as tall as its text. No file says it, so it goes by the images that were drawn
 * to fit in a line, or by the width that its formulas were drawn for: see `docs/spec/generate.md`. From the
 * whole Book, so that which chapters are packaged changes nothing. Undefined when it has neither.
 */
async function textSize(sections: Section[], image: BookContent["image"]): Promise<number | undefined> {
  const sizes = new Map<string, Promise<ReturnType<typeof sizeOf> | undefined>>();
  const measure = async (pictures: Picture[]) => {
    const found = [];
    for (const { source } of pictures) {
      if (source === undefined) continue;
      if (!sizes.has(source)) sizes.set(source, image(source).then(sizeOf).catch(unlessUnusable));
      const size = await sizes.get(source);
      if (size) found.push(size);
    }
    return found;
  };
  const inside = await measure(sections.flatMap(({ illustrations }) => [...illustrations.inside.values()].flatMap(({ shown }) => shown.flatMap(({ shown: one }) => (one.type === "image" ? [one] : [])))));
  const formulas = await measure(sections.flatMap(({ illustrations }) => illustrations.between.flatMap(({ shown }) => (shown.type === "image" && shown.formula ? [shown] : []))));
  const atLeast = (size: number) => (Number.isNaN(size) ? undefined : Math.max(size, SMALLEST_EM));
  const byHeight = atLeast(median(inside.map(({ height }) => height)) / INLINE_HEIGHT);
  const byWidth = atLeast(median(formulas.map(({ width }) => width)) / COLUMN_WIDTH);
  if (!byHeight || !byWidth) return byHeight ?? byWidth;
  // A few pictures beside text, such as a logo, are not formulas, and do not decide the size of many that are.
  const disagree = Math.max(byHeight, byWidth) > MOST_APART * Math.min(byHeight, byWidth);
  return disagree && formulas.length > inside.length ? byWidth : byHeight;
}

export function unlessUnusable(error: unknown): undefined {
  if (error instanceof UnusableImage) return undefined;
  throw error;
}

/** NaN when there are none. */
function median(values: number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  return (sorted[(sorted.length - 1) >> 1]! + sorted[sorted.length >> 1]!) / 2;
}
