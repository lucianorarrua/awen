import { execFile } from "node:child_process";
import type { Environment } from "./opus.ts";
import { Refusal, UnusableImage, type Image, type PrepareImage, type PreparedImage } from "./ports.ts";

/** Goes up when the same image would come out differently: how it is trimmed, scaled or told from a photograph. */
export const IMAGES_VERSION = 1;

/** Far above any real book, and low enough for what opens them here and on the phone. */
const MOST_PIXELS = 50_000_000;
const LONGEST_SIDE = 20_000;
/** The longest side of an image in a package. */
const PACKED_SIDE = 4_096;
/** Decoding one takes well under a second. */
const TIME_LIMIT = 60_000;

export type Size = { width: number; height: number };

/** How large an image says it is, without decoding it. Rejects with `UnusableImage` when it does not say, or is too large. */
export function sizeOf({ data, type }: Image): Size {
  const size = readSize(data, type);
  if (!size?.width || !size.height) throw new UnusableImage("it is damaged");
  const { width, height } = size;
  if (width > LONGEST_SIDE || height > LONGEST_SIDE || width * height > MOST_PIXELS) throw new UnusableImage(`it is too large, ${width} by ${height} pixels`);
  return size;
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
  for (let at = 2; at < data.length; ) {
    if (data[at] !== 0xff) return undefined;
    const marker = data.readUInt8(at + 1);
    // Filling before a marker.
    if (marker === 0xff) {
      at++;
      continue;
    }
    // Every kind of frame, and not the tables that have numbers among them.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: data.readUInt16BE(at + 5), width: data.readUInt16BE(at + 7) };
    at += 2 + data.readUInt16BE(at + 2);
  }
  return undefined;
}

/** Each format by its own name, so that what comes in a book is never taken for something that opens other files. */
const DEMUXERS = { jpg: "jpeg_pipe", png: "png_pipe", gif: "gif", webp: "webp_pipe" } as const;

type Pixels = Size & { /** Red, green, blue and alpha of each one. */ data: Buffer };
type Box = Size & { left: number; top: number };

/** Prepares images with the ffmpeg that the environment has. */
export const imagePreparer = (env: Environment): PrepareImage => async (image, formula) => {
  const original = sizeOf(image);
  const scale = Math.min(1, PACKED_SIDE / Math.max(original.width, original.height));
  const pixels = await decode(env, image, scale < 1);
  if (scale === 1 && (pixels.width !== original.width || pixels.height !== original.height)) throw new UnusableImage("it is damaged");

  const look = lookAt(pixels);
  if (!look.ink) throw new UnusableImage("it is blank");
  const drawing = formula || look.isDrawing;
  const box: Box = drawing ? look.ink : { ...pixels, left: 0, top: 0 };
  const { width, height } = box;
  const details = { width, height, drawing, scale: pixels.width / original.width };
  if (scale === 1 && width === original.width && height === original.height) return { ...image, ...details };
  const type = !drawing && look.isOpaque ? "jpg" : "png";
  return { data: await encode(env, pixels, box, type), type, ...details } satisfies PreparedImage;
};

/** The first picture of an image, no larger than goes in a package. */
async function decode(env: Environment, { data, type }: Image, shrink: boolean): Promise<Pixels> {
  const fit = `scale=w=${PACKED_SIDE}:h=${PACKED_SIDE}:force_original_aspect_ratio=decrease`;
  const input = ["-protocol_whitelist", "pipe", "-max_pixels", `${MOST_PIXELS}`, "-noautorotate", "-f", DEMUXERS[type], "-i", "pipe:0"];
  // PAM says the size before the pixels.
  const found = await ffmpeg(env, [...input, "-frames:v", "1", ...(shrink ? ["-vf", fit] : []), "-c:v", "pam", "-pix_fmt", "rgba", "-f", "image2pipe", "pipe:1"], data);
  const end = found.indexOf("ENDHDR\n");
  const header = /^P7\nWIDTH (\d+)\nHEIGHT (\d+)\nDEPTH 4\n/.exec(found.toString("latin1", 0, Math.max(end, 0)));
  if (!header) throw new UnusableImage("it is damaged");
  const pixels = { width: Number(header[1]), height: Number(header[2]), data: found.subarray(end + 7) };
  if (pixels.data.length !== pixels.width * pixels.height * 4) throw new UnusableImage("it is damaged");
  return pixels;
}

function encode(env: Environment, pixels: Pixels, box: Box, type: "jpg" | "png"): Promise<Buffer> {
  const input = ["-f", "rawvideo", "-pix_fmt", "rgba", "-video_size", `${pixels.width}x${pixels.height}`, "-i", "pipe:0"];
  const crop = ["-vf", `crop=${box.width}:${box.height}:${box.left}:${box.top}:exact=1`];
  const output = type === "jpg" ? ["-c:v", "mjpeg", "-q:v", "2", "-pix_fmt", "yuvj420p"] : ["-c:v", "png", "-pred", "mixed"];
  return ffmpeg(env, [...input, ...crop, ...output, "-f", "image2pipe", "pipe:1"], pixels.data);
}

function ffmpeg(env: Environment, args: string[], input: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = execFile("ffmpeg", ["-v", "error", ...args], { env, encoding: "buffer", maxBuffer: Infinity, timeout: TIME_LIMIT, killSignal: "SIGKILL" }, (error, output) => {
      if (!error) resolve(output);
      else if (error.code === "ENOENT") reject(new Refusal("awen needs ffmpeg to prepare the images, and it is not installed."));
      else reject(new UnusableImage("it is damaged, or ffmpeg cannot read it"));
    });
    // It may stop before reading all of it; how it ended says why.
    child.stdin!.on("error", () => {}).end(input);
  });
}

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
