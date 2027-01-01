import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { Ajv2020 } from "ajv/dist/2020.js";
import * as yauzl from "yauzl";
import { tempFolder } from "./run.ts";

export type Word = { from: number; to: number; startMs?: number; endMs?: number };
export type SentenceInFile = { at: number; text: string; startMs: number; endMs: number; words: Word[]; translation?: string; wordTranslations?: { words: number[]; translation: string; pronunciation?: string }[]; scripts?: ScriptInFile[]; images?: ({ offset: number } & ImageInFile)[]; formulas?: { offset: number; text: string; scripts?: ScriptInFile[] }[] };
type ScriptInFile = { from: number; to: number; type: "sub" | "sup" };
export type ImageInFile = { image: string; width?: number; height?: number; formula?: true; drawing?: true; pixelsPerEm?: number; description?: string };
/** `sentences` only in those of type `text`, and the others only in those that have them. */
export type ChapterInFile = { blocks: ({ type: string; sentences: SentenceInFile[] } & Partial<ImageInFile> & { caption?: string; captionScripts?: ScriptInFile[]; text?: string; scripts?: ScriptInFile[]; rows?: { cells: { text: string; scripts?: ScriptInFile[] }[] }[] })[] };
export type Entry = { title: string; start: number; end: number; words: number; narrated: boolean; chapter?: { text: string; audio: string; durationMs: number } };
export type Index = {
  version: number;
  book: { fingerprint: string; title: string; authors: string[]; language: string; cover?: string; binding?: string };
  translationLanguage: string;
  contents: Entry[];
};
export type OpenPackage = { files: Map<string, Buffer>; index: Index; chapters: ChapterInFile[] };

const schema = async (name: string) => JSON.parse(await readFile(new URL(`../../../docs/spec/schema/${name}.schema.json`, import.meta.url), "utf8"));
const ajv = new Ajv2020({ allErrors: true });
const checks = { index: ajv.compile(await schema("index")), chapter: ajv.compile(await schema("chapter")) };

/** What a schema has against a value. Empty when it is valid. */
export const problems = (kind: keyof typeof checks, value: unknown): string[] =>
  checks[kind](value) ? [] : checks[kind].errors!.map(({ instancePath, message }) => `${instancePath} ${message}`);

/** Opens a package with nothing of the pipeline, and checks everything that `docs/spec/book-package.md` promises about it. */
export async function openPackage(path: string): Promise<OpenPackage> {
  const files = new Map<string, Buffer>();
  const zip = await yauzl.openPromise(path, { lazyEntries: true });
  for await (const entry of zip.eachEntry()) {
    const chunks: Buffer[] = [];
    for await (const chunk of await zip.openReadStreamPromise(entry)) chunks.push(chunk as Buffer);
    assert.ok(!files.has(entry.fileName), `${entry.fileName} is there once`);
    files.set(entry.fileName, Buffer.concat(chunks));
  }
  const json = (name: string) => JSON.parse(files.get(name)!.toString("utf8"));
  const index: Index = json("awen.json");
  assert.deepEqual(problems("index", index), []);

  const named = ["awen.json", ...(index.book.cover ? [index.book.cover] : [])];
  const chapters: ChapterInFile[] = [];
  for (const { chapter, narrated, start, end } of index.contents) {
    if (!chapter) continue;
    assert.ok(narrated);
    named.push(chapter.text, chapter.audio);
    const content: ChapterInFile = json(chapter.text);
    assert.deepEqual(problems("chapter", content), []);
    checkOrder(content, { start, end, durationMs: chapter.durationMs });
    const images = imagesOf(content);
    for (const [i, path] of images.entries()) assert.match(path, new RegExp(`^images/${start}-${i + 1}\\.`), "numbered as they are seen");
    named.push(...images);
    chapters.push(content);
  }
  assert.deepEqual([...files.keys()].sort(), named.sort());
  return { files, index, chapters };
}

function checkOrder({ blocks }: ChapterInFile, { start, end, durationMs }: { start: number; end: number; durationMs: number }): void {
  let time = 0;
  let position = start - 1;
  for (const { caption, captionScripts, text, scripts, rows = [] } of blocks) {
    checkScripts(caption, captionScripts);
    checkScripts(text, scripts);
    for (const { cells } of rows) for (const cell of cells) checkScripts(cell.text, cell.scripts);
  }
  for (const { at, text, startMs, endMs, words, scripts, images = [], formulas = [] } of blocks.flatMap(({ sentences = [] }) => sentences)) {
    checkScripts(text, scripts);
    for (const inside of [images, formulas]) {
      const offsets = inside.map(({ offset }) => offset);
      assert.deepEqual(offsets, offsets.toSorted((a, b) => a - b));
      assert.ok(offsets.every((offset) => offset <= [...text].length), `${text} has all that it shows inside`);
    }
    assert.ok(at > position && at < end, `${text} is in its place`);
    assert.ok(startMs >= time && endMs > startMs && endMs <= durationMs, `${text} is in its time`);
    let [wordTime, offset] = [startMs, 0];
    for (const word of words) {
      assert.ok(word.from >= offset && word.to > word.from && word.to <= [...text].length);
      offset = word.to;
      if (word.startMs === undefined) continue;
      assert.ok(word.startMs >= wordTime && word.endMs! > word.startMs && word.endMs! <= endMs);
      wordTime = word.endMs!;
    }
    [time, position] = [endMs, at];
  }
}

function checkScripts(text = "", scripts: ScriptInFile[] = []): void {
  let end = 0;
  for (const { from, to } of scripts) {
    assert.ok(from >= end && to > from && to <= [...text].length, `${text} has its scripts in order`);
    end = to;
  }
}

/** The images that a chapter names, each once, in the order they are seen. */
const imagesOf = ({ blocks }: ChapterInFile): string[] => [...new Set(blocks.flatMap(({ image, sentences = [] }) => [...(image ? [image] : []), ...sentences.flatMap(({ images = [] }) => images.map((one) => one.image))]))];

export const wordsOf = ({ text, words }: SentenceInFile): string[] => words.map(({ from, to }) => [...text].slice(from, to).join(""));

/** The codec, the channels and how long the sound really is once decoded. */
export async function listen(audio: Buffer): Promise<{ codec: string; channels: number; container: string; ms: number }> {
  const path = `${await tempFolder()}/audio`;
  await writeFile(path, audio);
  const run = promisify(execFile);
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,channels:format=format_name", "-of", "json", path]);
  const { streams, format } = JSON.parse(stdout);
  const pcm = await run("ffmpeg", ["-v", "error", "-i", path, "-f", "s16le", "-ar", "48000", "-"], { encoding: "buffer", maxBuffer: 1e9 });
  return { codec: streams[0].codec_name, channels: streams[0].channels, container: format.format_name, ms: pcm.stdout.length / 2 / streams[0].channels / 48 };
}
