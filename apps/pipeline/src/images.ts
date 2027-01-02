import { execFile } from "node:child_process";
import type { Environment } from "./opus.ts";
import { Refusal, UnpreparedImage, UnusableImage, type FlattenImage, type Image, type PrepareImage, type PreparedImage } from "./ports.ts";

/** Goes up when the same image would come out differently: how it is turned, trimmed, scaled, written or told from a photograph. */
export const IMAGES_VERSION = 2;

/** Far above any real book, and low enough for what opens them here and on the phone. */
const MOST_PIXELS = 50_000_000;
const LONGEST_SIDE = 20_000;
/** The longest side of an image in a package. */
const PACKED_SIDE = 4_096;
/** The longest side of one that a language model looks at, which makes larger ones smaller itself. Room is left around it, in pixels. */
const [SEEN_SIDE, MARGIN] = [1_568, 16];
/** Decoding one takes well under a second. */
const TIME_LIMIT = 60_000;

export type Size = { width: number; height: number };

/** How large an image says it is when it is seen upright, without decoding it. Rejects with `UnusableImage` when it does not say, or is too large. */
export function sizeOf({ data, type }: Image): Size {
  const size = readSize(data, type);
  if (!size?.width || !size.height) throw new UnusableImage("it is damaged");
  const { width, height } = size;
  if (width > LONGEST_SIDE || height > LONGEST_SIDE || width * height > MOST_PIXELS) throw new UnusableImage(`it is too large, ${width} by ${height} pixels`);
  return type === "jpg" && orientationOf(data) >= 5 ? { width: height, height: width } : size;
}

function readSize(data: Buffer, type: Image["type"]): Size | undefined {
  try {
    switch (type) {
      case "png":
        return data.toString("latin1", 12, 16) === "IHDR" ? { width: data.readUInt32BE(16), height: data.readUInt32BE(20) } : undefined;
      case "gif":
        return { width: data.readUInt16LE(6), height: data.readUInt16LE(8) };
      case "webp":
        return webpSize(data);
      case "jpg":
        return jpegSize(data);
    }
  } catch (error) {
    // It ends before saying it.
    if (error instanceof RangeError) return undefined;
    throw error;
  }
}

function webpSize(data: Buffer): Size | undefined {
  switch (data.toString("latin1", 12, 16)) {
    case "VP8X":
      return { width: data.readUIntLE(24, 3) + 1, height: data.readUIntLE(27, 3) + 1 };
    case "VP8L": {
      const bits = data.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    case "VP8 ":
      return { width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff };
  }
  return undefined;
}

function jpegSize(data: Buffer): Size | undefined {
  for (const { marker, at } of jpegSegments(data)) {
    // Every kind of frame, and not the tables that have numbers among them.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: data.readUInt16BE(at + 5), width: data.readUInt16BE(at + 7) };
  }
  return undefined;
}

/** What a JPEG has before its pixels, and where the marker of each piece is. Throws a `RangeError` when it ends before them. */
function* jpegSegments(data: Buffer): Generator<{ marker: number; at: number }> {
  for (let at = 2; at < data.length; ) {
    if (data[at] !== 0xff) return;
    const marker = data.readUInt8(at + 1);
    // Filling before a marker.
    if (marker === 0xff) {
      at++;
      continue;
    }
    if (marker === 0xda) return;
    yield { marker, at };
    at += 2 + data.readUInt16BE(at + 2);
  }
}

/** How a camera says that a JPEG has to be turned to be upright, from 1, which is not at all, to 8. */
function orientationOf(data: Buffer): number {
  try {
    for (const { marker, at } of jpegSegments(data)) {
      if (marker !== 0xe1 || data.toString("latin1", at + 4, at + 10) !== "Exif\0\0") continue;
      const exif = data.subarray(at + 10, at + 2 + data.readUInt16BE(at + 2));
      const little = exif.toString("latin1", 0, 2) === "II";
      const short = (from: number) => (little ? exif.readUInt16LE(from) : exif.readUInt16BE(from));
      const start = little ? exif.readUInt32LE(4) : exif.readUInt32BE(4);
      for (let i = 0; i < short(start); i++) {
        const entry = start + 2 + 12 * i;
        if (short(entry) !== 0x0112) continue;
        const value = short(entry + 8);
        return value >= 1 && value <= 8 ? value : 1;
      }
      return 1;
    }
  } catch (error) {
    // It ends before saying it.
    if (!(error instanceof RangeError)) throw error;
  }
  return 1;
}

/** What makes each orientation upright, by its number. */
const TURNS = ["", "", "hflip", "hflip,vflip", "vflip", "transpose=0", "transpose=1", "transpose=3", "transpose=2"];

/** Each format by its own name, so that what comes in a book is never taken for something that opens other files. */
const DEMUXERS = { jpg: "jpeg_pipe", png: "png_pipe", gif: "gif", webp: "webp_pipe" } as const;

type Pixels = Size & { /** Red, green, blue and alpha of each one. */ data: Buffer };
type Box = Size & { left: number; top: number };

/** Prepares images with the ffmpeg that the environment has. */
export const imagePreparer = (env: Environment, timeLimit = TIME_LIMIT): PrepareImage => async (image, formula) => {
  const ffmpeg = runnerOf(env, timeLimit);
  const turn = image.type === "jpg" ? TURNS[orientationOf(image.data)]! : "";
  const original = sizeOf(image);
  const scale = Math.min(1, PACKED_SIDE / Math.max(original.width, original.height));
  const pixels = await decode(ffmpeg, image, turn, scale < 1 ? PACKED_SIDE : undefined);
  if (scale === 1 && (pixels.width !== original.width || pixels.height !== original.height)) throw new UnusableImage("it is damaged");

  const look = lookAt(pixels);
  if (!look.ink) throw new UnusableImage("it is blank");
  const drawing = formula || look.isDrawing;
  const box: Box = drawing ? look.ink : { ...pixels, left: 0, top: 0 };
  const { width, height } = box;
  const details = { width, height, drawing, scale: pixels.width / original.width };
  if (!turn && scale === 1 && width === original.width && height === original.height) return { ...image, ...details };
  const write = async (output: keyof typeof OUTPUTS) => ({ data: await encode(ffmpeg, pixels, box, output), type: OUTPUTS[output].type, ...details }) satisfies PreparedImage;
  if (!look.isOpaque) return write("transparent");
  if (!drawing) return write("photograph");
  const exact = await write("opaque");
  if (image.type !== "jpg") return exact;
  // The noise that JPEG leaves around ink takes more room in a PNG than it had.
  const noisy = await write("drawing");
  return noisy.data.length < exact.data.length ? noisy : exact;
};

/** Puts images on white with the ffmpeg that the environment has. */
export const imageFlattener = (env: Environment, timeLimit = TIME_LIMIT): FlattenImage => async (image) => {
  const ffmpeg = runnerOf(env, timeLimit);
  const size = sizeOf(image);
  const most = SEEN_SIDE - 2 * MARGIN;
  const pixels = await decode(ffmpeg, image, image.type === "jpg" ? TURNS[orientationOf(image.data)]! : "", Math.max(size.width, size.height) > most ? most : undefined);
  const { ink } = lookAt(pixels);
  if (!ink) throw new UnusableImage("it is blank");
  const flat = onWhite(pixels, ink);
  return { data: await encode(ffmpeg, flat, { ...flat, left: 0, top: 0 }, "opaque"), type: "png" };
};

/** A piece of an image over white, with room around it. */
function onWhite({ width, data }: Pixels, box: Box): Pixels {
  const size = { width: box.width + 2 * MARGIN, height: box.height + 2 * MARGIN };
  const flat = Buffer.alloc(size.width * size.height * 4, 255);
  for (let y = 0; y < box.height; y++) {
    for (let x = 0; x < box.width; x++) {
      const from = ((box.top + y) * width + box.left + x) * 4;
      const to = ((MARGIN + y) * size.width + MARGIN + x) * 4;
      const alpha = data[from + 3]!;
      for (let i = 0; i < 3; i++) flat[to + i] = Math.round((data[from + i]! * alpha + 255 * (255 - alpha)) / 255);
    }
  }
  return { ...size, data: flat };
}

/** Black ink at the lower right of a small white square, in each format. */
const KNOWN = {
  jpg: "/9j/2wBDAAgEBAQEBAUFBQUFBQYGBgYGBgYGBgYGBgYHBwcICAgHBwcGBgcHCAgICAkJCQgICAgJCQoKCgwMCwsODg4RERT/xABMAAEBAQAAAAAAAAAAAAAAAAAABwgBAQAAAAAAAAAAAAAAAAAAAAAQAQAAAAAAAAAAAAAAAAAAAAARAQAAAAAAAAAAAAAAAAAAAAD/wAARCAAQABADARIAAhIAAxIA/9oADAMBAAIRAxEAPwC/gAMAAD//2Q==",
  png: "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAAAAAA6mKC9AAAACXBIWXMAAAAAAAAAAQCEeRdzAAAAFUlEQVR4nGP8z4AKWBgGVoBxYN0BADB/AT7rX2LaAAAAAElFTkSuQmCC",
  gif: "R0lGODlhEAAQAIAAAP///wAAACwAAAAAEAAQAAACGYSPqcvtD6OcNNhrGcZ65+V9Shh0nrmhWAEAOw==",
  webp: "UklGRigAAABXRUJQVlA4TBsAAAAvD8ADAA8w//M///MfeBALJvlLd04hov8TsCcA",
};

/** Prepares a small image of each format, and rejects with `Refusal` when one fails, so that a long job does not leave all of them out. */
export async function checkPreparer(prepare: PrepareImage, types: Iterable<Image["type"]>): Promise<void> {
  // A JPEG of a formula is written in both formats.
  for (const type of new Set<Image["type"]>(["jpg", ...types])) {
    await prepare({ data: Buffer.from(KNOWN[type], "base64"), type }, true).catch((error: unknown) => {
      if (!(error instanceof UnusableImage || error instanceof UnpreparedImage)) throw error;
      throw new Refusal(`The images cannot be prepared: ${error instanceof UnusableImage ? `ffmpeg cannot read ${type.toUpperCase()}${error.cause ? `: ${error.cause}` : ""}` : error.message}`);
    });
  }
}

/** The first picture of an image, made to fit in a square of `side` when there is one. */
async function decode(ffmpeg: Ffmpeg, { data, type }: Image, turn: string, side: number | undefined): Promise<Pixels> {
  const fit = `scale=w=${side}:h=${side}:force_original_aspect_ratio=decrease`;
  const input = ["-protocol_whitelist", "pipe", "-max_pixels", `${MOST_PIXELS}`, "-noautorotate", "-f", DEMUXERS[type], "-i", "pipe:0"];
  const filters = [turn, side ? fit : ""].filter(Boolean).join(",");
  // PAM says the size before the pixels.
  const found = await ffmpeg([...input, "-frames:v", "1", ...(filters ? ["-vf", filters] : []), "-c:v", "pam", "-pix_fmt", "rgba", "-f", "image2pipe", "pipe:1"], data).catch((error: unknown) => {
    throw error instanceof Complaint ? new UnusableImage("it is damaged, or ffmpeg cannot read it", { cause: error.message }) : error;
  });
  const end = found.indexOf("ENDHDR\n");
  const header = /^P7\nWIDTH (\d+)\nHEIGHT (\d+)\nDEPTH 4\n/.exec(found.toString("latin1", 0, Math.max(end, 0)));
  if (!header) throw new UnusableImage("it is damaged");
  const pixels = { width: Number(header[1]), height: Number(header[2]), data: found.subarray(end + 7) };
  if (pixels.data.length !== pixels.width * pixels.height * 4) throw new UnusableImage("it is damaged");
  return pixels;
}

/** How each kind of image is written again. */
const OUTPUTS = {
  transparent: { type: "png", args: ["-c:v", "png", "-pred", "mixed", "-pix_fmt", "rgba"] },
  opaque: { type: "png", args: ["-c:v", "png", "-pred", "mixed", "-pix_fmt", "rgb24"] },
  photograph: { type: "jpg", args: ["-c:v", "mjpeg", "-q:v", "2", "-pix_fmt", "yuvj420p"] },
  // With the color of every pixel, or thin colored lines would blur.
  drawing: { type: "jpg", args: ["-c:v", "mjpeg", "-q:v", "2", "-pix_fmt", "yuvj444p"] },
} as const;

function encode(ffmpeg: Ffmpeg, pixels: Pixels, box: Box, output: keyof typeof OUTPUTS): Promise<Buffer> {
  const input = ["-f", "rawvideo", "-pix_fmt", "rgba", "-video_size", `${pixels.width}x${pixels.height}`, "-i", "pipe:0"];
  const crop = ["-vf", `crop=${box.width}:${box.height}:${box.left}:${box.top}:exact=1`];
  return ffmpeg([...input, ...crop, ...OUTPUTS[output].args, "-f", "image2pipe", "pipe:1"], pixels.data).catch((error: unknown) => {
    // These pixels were already read, so nothing is wrong with the image.
    throw error instanceof Complaint ? new UnpreparedImage(`ffmpeg could not write it${error.message && `: ${error.message}`}`) : error;
  });
}

/** What ffmpeg said when it ended by itself without doing what it was asked. */
class Complaint extends Error {}
type Ffmpeg = (args: string[], input: Buffer) => Promise<Buffer>;

/** Rejects with `Complaint` when ffmpeg says no, and with `UnpreparedImage` when it did not get to say it. */
const runnerOf = (env: Environment, timeLimit: number): Ffmpeg => (args, input) =>
  new Promise((resolve, reject) => {
    const notStarted = ({ code, message }: NodeJS.ErrnoException) => reject(code === "ENOENT" ? new Refusal("awen needs ffmpeg to prepare the images, and it is not installed.") : new UnpreparedImage(`ffmpeg could not start: ${message}`));
    try {
      const child = execFile("ffmpeg", ["-v", "error", ...args], { env, encoding: "buffer", maxBuffer: Infinity, timeout: timeLimit, killSignal: "SIGKILL" }, (error, output, said) => {
        if (!error) resolve(output);
        else if (typeof error.code === "string") notStarted(error as NodeJS.ErrnoException);
        else if (error.killed) reject(new UnpreparedImage(`ffmpeg took over ${timeLimit / 1000} seconds`));
        else if (error.signal) reject(new UnpreparedImage(`ffmpeg was stopped by something else (${error.signal})`));
        else reject(new Complaint(said.toString("utf8").trim()));
      });
      // It may stop before reading all of it; how it ended says why. It has no input when it could not start.
      child.stdin?.on("error", () => {}).end(input);
    } catch (error) {
      // Some of what keeps it from starting, such as no memory, is thrown at once.
      notStarted(error as NodeJS.ErrnoException);
    }
  });

/** Over white, one that has all its colors above this cannot be told from the page. */
const BLANK = 247;
/** From what share of pixels that the page shows through an image is a drawing. */
const TRANSPARENT = 0.2;
/**
 * Below what share of pixels neither light nor dark an image is a drawing, and which those are, from 0 to 1. In the two books
 * it was measured in, small signatures and ornaments have up to 11%, all in their soft edges, and shaded drawings at least 19%.
 */
const MIDDLE = { share: 0.12, from: 0.2, to: 0.85 };

/** Where the ink of an image is, undefined when it has none, and whether it is a drawing and not a photograph. */
function lookAt({ width, height, data }: Pixels): { ink: Box | undefined; isDrawing: boolean; isOpaque: boolean } {
  let [left, top, right, bottom] = [width, height, -1, -1];
  let [clear, seeThrough, middle] = [0, 0, 0];
  for (let y = 0, at = 0; y < height; y++) {
    for (let x = 0; x < width; x++, at += 4) {
      const alpha = data[at + 3]!;
      const white = 255 * (255 - alpha);
      const [red, green, blue] = [(data[at]! * alpha + white) / 255, (data[at + 1]! * alpha + white) / 255, (data[at + 2]! * alpha + white) / 255];
      if (alpha < 255) seeThrough++;
      if (alpha < 128) clear++;
      const light = (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
      if (light > MIDDLE.from && light < MIDDLE.to) middle++;
      if (red > BLANK && green > BLANK && blue > BLANK) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      bottom = y;
    }
  }
  const all = width * height;
  return {
    ink: right < 0 ? undefined : { left, top, width: right - left + 1, height: bottom - top + 1 },
    // Transparency first: a flat drawing can have many middle tones, and a photograph is never see-through.
    isDrawing: clear >= TRANSPARENT * all || middle < MIDDLE.share * all,
    isOpaque: !seeThrough,
  };
}
