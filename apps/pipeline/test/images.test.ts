import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { checkPreparer, imageFlattener, imagePreparer, sizeOf } from "../src/images.ts";
import { Refusal, UnpreparedImage, UnusableImage, type Image, type PreparedImage } from "../src/ports.ts";
import { BLACK, CLEAR, FORMATS, inked, photo, png, RED, turned, WHITE } from "./make-image.ts";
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

/** What ffmpeg makes of some input. */
const ffmpeg = (args: string[], input: Buffer) =>
  new Promise<Buffer>((resolve, reject) => void execFile("ffmpeg", ["-v", "error", ...args, "pipe:1"], { encoding: "buffer", maxBuffer: 1e9 }, (error, output) => (error ? reject(error) : resolve(output))).stdin!.end(input));
const asJpeg = async (data: Buffer, quality = 2): Promise<Image> => ({ type: "jpg", data: await ffmpeg(["-f", "png_pipe", "-i", "pipe:0", "-c:v", "mjpeg", "-q:v", `${quality}`, "-pix_fmt", "yuvj444p", "-f", "image2pipe"], data) });
/** The light of each pixel, as an image viewer that knows nothing of cameras sees it. */
const lightOf = ({ data, type }: Image) => ffmpeg(["-noautorotate", "-f", type === "jpg" ? "jpeg_pipe" : `${type}_pipe`, "-i", "pipe:0", "-pix_fmt", "gray", "-f", "rawvideo"], data);

test("a JPEG that a camera says how to turn is carried upright, and says it no more", async () => {
  // Dark at the upper left, middle at the upper right and light below, which no turn leaves as it was.
  const [width, height] = [48, 32];
  const upright = (x: number, y: number) => (y >= height / 2 ? 200 : x < width / 2 ? 70 : 130);
  /** Where each pixel of the file goes, by the Exif standard. */
  const stored: Record<number, (x: number, y: number) => [number, number]> = {
    2: (x, y) => [width - 1 - x, y],
    3: (x, y) => [width - 1 - x, height - 1 - y],
    4: (x, y) => [x, height - 1 - y],
    5: (x, y) => [y, x],
    6: (x, y) => [width - 1 - y, x],
    7: (x, y) => [width - 1 - y, height - 1 - x],
    8: (x, y) => [y, height - 1 - x],
  };
  for (const [orientation, place] of Object.entries(stored)) {
    const size = Number(orientation) >= 5 ? ([height, width] as const) : ([width, height] as const);
    const file = await asJpeg(png(...size, (x, y) => Array(3).fill(upright(...place(x, y))) as [number, number, number]));
    for (const order of ["II", "MM"] as const) {
      const image: Image = { type: "jpg", data: turned(file.data, Number(orientation), order) };
      assert.deepEqual(sizeOf(image), { width, height });
      const prepared = await prepare(image, false);
      assert.deepEqual(described(prepared), { type: "jpg", width, height, drawing: false, scale: 1 }, orientation);
      assert.equal(prepared.data.includes("Exif"), false);
      const light = await lightOf(prepared);
      for (const [x, y] of [[8, 8], [40, 8], [8, 24], [40, 24]] as const) assert.ok(Math.abs(light[y * width + x]! - upright(x, y)) < 8, `${orientation} at ${x}, ${y}`);
    }
  }
});

test("a JPEG that is upright, or does not say it well, is carried byte by byte", async () => {
  const { data } = await asJpeg(photo(60, 40));
  const cut = turned(data, 6);
  // Where its list starts, far past its end.
  cut.writeUInt32BE(0xffffff00, 2 + 4 + 6 + 4);
  for (const file of [turned(data, 1), turned(data, 0), turned(data, 9, "II"), cut]) {
    const prepared = await prepare({ type: "jpg", data: file }, false);
    assert.deepEqual([prepared.width, prepared.height], [60, 40]);
    assert.equal(prepared.data, file);
  }
});

test("a turned JPEG that is too large is made smaller upright", async () => {
  const { data } = await asJpeg(png(5_000, 16, (x) => [x % 256, 128, 128]));
  const { width, height, scale } = await prepare({ type: "jpg", data: turned(data, 6) }, false);
  assert.deepEqual([width, height], [13, 4_096]);
  assert.ok(Math.abs(scale - 0.8192) < 0.01);
});

/** Thin lines in every direction, with soft edges, and white margins. */
const lines = png(640, 480, (x, y) => {
  if (x < 64 || x >= 576 || y < 64 || y >= 416) return WHITE;
  const light = Math.min(255, 110 * Math.abs(((x * 0.37 + y) % 34) - 3), 110 * Math.abs((Math.hypot(x - 300, y - 200) % 41) - 3));
  return [light, light, light];
});

test("a JPEG drawing does not grow because it lost its margins, and keeps its lines", async () => {
  for (const formula of [true, false]) {
    const original = await asJpeg(lines, 5);
    const prepared = await prepare(original, formula);
    assert.deepEqual([prepared.type, prepared.drawing], ["jpg", true]);
    assert.ok(prepared.width < 540);
    assert.ok(prepared.data.length < 1.5 * original.data.length, `${original.data.length} to ${prepared.data.length}`);
    // The same piece of the original, whose ink may start a little before the lines.
    const [before, after] = await Promise.all([lightOf(original), lightOf(prepared)]);
    let best = { mean: Infinity, most: Infinity };
    for (let top = 48; top <= 64; top++) for (let left = 48; left <= 64; left++) {
      let [sum, most] = [0, 0];
      for (let i = 0; i < after.length && sum < best.mean * after.length; i++) {
        const apart = Math.abs(after[i]! - before[(top + Math.floor(i / prepared.width)) * 640 + left + (i % prepared.width)]!);
        sum += apart;
        most = Math.max(most, apart);
      }
      if (sum / after.length < best.mean) best = { mean: sum / after.length, most };
    }
    assert.ok(best.mean < 1.5 && best.most < 24, JSON.stringify(best));
  }
  // What had no loss does not get any.
  assert.equal((await prepare(asPng(lines), true)).type, "png");
  // Ink that JPEG leaves no noise around is smaller as a PNG.
  assert.equal((await prepare({ type: "jpg", data: FORMATS.jpg }, true)).type, "png");
});

/** An `ffmpeg` that does something else. */
async function fake(script: string, mode = 0o755, timeLimit?: number) {
  const folder = await tempFolder();
  await writeFile(join(folder, "ffmpeg"), `#!/bin/sh\n${script}\n`, { mode });
  return imagePreparer({ PATH: `${folder}:${process.env.PATH}` }, timeLimit);
}
const unprepared = (message: RegExp) => (error: unknown) => error instanceof UnpreparedImage && message.test(error.message);
const real = `PATH='${process.env.PATH}' exec ffmpeg "$@"`;

test("when ffmpeg fails and the image does not, it says so", async () => {
  const image = asPng(inked(100, 40, box, BLACK, WHITE));
  await assert.rejects((await fake("kill -9 $$"))(image, true), unprepared(/ffmpeg was stopped by something else \(SIGKILL\)/));
  await assert.rejects((await fake("exec sleep 30", 0o755, 200))(image, true), unprepared(/ffmpeg took over 0\.2 seconds/));
  await assert.rejects((await fake(`case "$*" in *rawvideo*) echo 'no memory' >&2; exit 1;; esac\n${real}`))(image, true), unprepared(/ffmpeg could not write it: no memory/));
  const folder = await tempFolder();
  await writeFile(join(folder, "ffmpeg"), "", { mode: 0o644 });
  await assert.rejects(imagePreparer({ PATH: folder })(image, true), unprepared(/ffmpeg could not start: .*EACCES/));
  await assert.rejects((await fake("echo 'bad data' >&2; exit 1"))(image, true), unusable(/^it is damaged, or ffmpeg cannot read it$/));
});

test("finds out beforehand that ffmpeg cannot prepare images", async () => {
  const refuses = (message: RegExp) => (error: unknown) => error instanceof Refusal && message.test(error.message);
  await checkPreparer(prepare, ["png", "gif", "webp", "jpg"]);
  const without = (what: string) => fake(`case "$*" in *${what}*) echo 'Unknown ${what}' >&2; exit 1;; esac\n${real}`);
  await assert.rejects(checkPreparer(await without("webp_pipe"), ["png", "webp"]), refuses(/^The images cannot be prepared: ffmpeg cannot read WEBP: Unknown webp_pipe$/));
  await checkPreparer(await without("webp_pipe"), ["png"]);
  for (const encoder of ["mjpeg", "rgb24"]) await assert.rejects(checkPreparer(await without(encoder), ["png"]), refuses(new RegExp(`^The images cannot be prepared: ffmpeg could not write it: Unknown ${encoder}$`)));
  await assert.rejects(checkPreparer(imagePreparer({ PATH: await tempFolder() }), []), refuses(/ffmpeg to prepare the images, and it is not installed/));
});

test("an image for a language model is its ink on white, with room around it, and no larger than it looks at", async () => {
  const flatten = imageFlattener(process.env);
  const flat = await flatten(asPng(inked(100, 40, box, BLACK, CLEAR)));
  assert.deepEqual([flat.type, sizeOf(flat)], ["png", { width: 20 + 32, height: 12 + 32 }]);
  // Nothing of it is see-through, and its ink is where it was.
  const seen = await prepare(flat, true);
  assert.deepEqual([seen.width, seen.height], [20, 12]);
  assert.equal(flat.data.readUInt8(25), 2, "RGB, without alpha");
  const large = sizeOf(await flatten(asPng(inked(4000, 100, { left: 0, top: 0, width: 4000, height: 100 }, BLACK, WHITE))));
  assert.ok(large.width <= 1568 && large.width > 1500, `${large.width}`);
  await assert.rejects(flatten(asPng(inked(20, 20, { left: 0, top: 0, width: 0, height: 0 }, BLACK, CLEAR))), unusable(/blank/));
});
