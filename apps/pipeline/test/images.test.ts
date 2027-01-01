import assert from "node:assert/strict";
import { test } from "node:test";
import { imagePreparer } from "../src/images.ts";
import { UnusableImage, type Image, type PreparedImage } from "../src/ports.ts";
import { BLACK, CLEAR, FORMATS, inked, photo, png, RED, WHITE } from "./make-image.ts";
import { tempFolder } from "./run.ts";

const prepare = imagePreparer(process.env);
const asPng = (data: Buffer): Image => ({ data, type: "png" });
const box = { left: 30, top: 10, width: 20, height: 12 };
const described = ({ data: _, ...details }: PreparedImage) => details;
const unusable = (message: RegExp) => (error: unknown) => error instanceof UnusableImage && message.test(error.message);

test("a formula loses its blank margins, and nothing of its ink", async () => {
  for (const ground of [CLEAR, WHITE]) {
    const formula = await prepare(asPng(inked(100, 40, box, BLACK, ground)), true);
    assert.deepEqual(described(formula), { type: "png", width: 20, height: 12, drawing: true, scale: 1 });
    // What is left is all ink, so there is nothing more to trim.
    assert.equal((await prepare(asPng(formula.data), true)).data, formula.data);
  }
});

test("every format that a package takes can be read", async () => {
  for (const [type, data] of Object.entries(FORMATS) as [Image["type"], Buffer][]) {
    const { width, height, drawing, type: written } = await prepare({ data, type }, true);
    assert.deepEqual([written, drawing], ["png", true], type);
    // JPEG leaves a little color around the box.
    const spread = type === "jpg" ? 8 : 0;
    assert.ok(width >= 16 && width <= 16 + spread && height >= 10 && height <= 10 + spread, `${type}: ${width} by ${height}`);
  }
});

test("a photograph is carried as it is, byte by byte", async () => {
  const original = photo(60, 40);
  const prepared = await prepare(asPng(original), false);
  assert.deepEqual(described(prepared), { type: "png", width: 60, height: 40, drawing: false, scale: 1 });
  assert.equal(prepared.data, original);
});

test("tells a drawing from a photograph", async () => {
  const isDrawing = async (data: Buffer) => (await prepare(asPng(data), false)).drawing;
  assert.equal(await isDrawing(inked(100, 40, box, BLACK, WHITE)), true);
  // Many middle tones, and the page shows through a quarter of it.
  assert.equal(await isDrawing(png(40, 40, (x, y) => (x < 10 ? CLEAR : [120, 130, 60 + y]))), true);
  assert.equal(await isDrawing(png(40, 40, (x, y) => (x < 4 ? CLEAR : [120, 130, 60 + y]))), false);
  // The soft edges of thin strokes, as in a small signature, are middle tones too.
  const strokes = (every: number) => png(40, 40, (x) => (x % every === 0 ? [128, 128, 128] : x % every === 1 ? BLACK : WHITE));
  assert.equal(await isDrawing(strokes(10)), true);
  assert.equal(await isDrawing(strokes(5)), false);
  assert.equal(await isDrawing(photo(40, 40)), false);
});

test("the color of a drawing is ink too", async () => {
  const { width, height } = await prepare(asPng(png(60, 40, (x, y) => (y === 5 && x > 9 ? RED : x === 20 && y > 4 && y < 30 ? BLACK : CLEAR))), false);
  assert.deepEqual([width, height], [50, 25]);
});

test("an image too large for the phone is made smaller, and says how much", async () => {
  const wide = await prepare(asPng(png(5_000, 10, (x) => [x % 256, 128, 128])), false);
  assert.deepEqual([wide.width, wide.height, wide.type, wide.drawing], [4_096, 8, "jpg", false]);
  assert.ok(Math.abs(wide.scale - 0.8192) < 1e-9);
});

test("refuses an image that would take too much memory, without opening it", async () => {
  const header = (width: number, height: number) => {
    const data = Buffer.from(png(1, 1, () => BLACK));
    data.writeUInt32BE(width, 16);
    data.writeUInt32BE(height, 20);
    return asPng(data);
  };
  const noFfmpeg = imagePreparer({ PATH: await tempFolder() });
  await assert.rejects(noFfmpeg(header(20_001, 1), true), unusable(/too large, 20001 by 1 pixels/));
  await assert.rejects(noFfmpeg(header(10_000, 5_001), true), unusable(/too large/));
});

test("refuses what is damaged, blank or not what it says", async () => {
  const whole = inked(100, 40, box, BLACK, WHITE);
  await assert.rejects(prepare(asPng(whole.subarray(0, 20)), false), unusable(/damaged/));
  await assert.rejects(prepare(asPng(Buffer.concat([whole.subarray(0, 33), Buffer.from("nothing else")])), false), unusable(/damaged/));
  for (const [type, { length }] of Object.entries(FORMATS).map(([type, data]) => [type as Image["type"], data] as const)) {
    await assert.rejects(prepare({ type, data: FORMATS[type].subarray(0, Math.min(length, 14)) }, false), unusable(/damaged/), type);
  }
  for (const blank of [WHITE, CLEAR]) await assert.rejects(prepare(asPng(png(8, 8, () => blank)), false), unusable(/blank/));
});
