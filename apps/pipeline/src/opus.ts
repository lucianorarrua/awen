import { spawn } from "node:child_process";
import { once } from "node:events";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { buffer, text } from "node:stream/consumers";
import { Refusal, type Encode } from "./ports.ts";

export type Environment = Record<string, string | undefined>;

/** Writes Opus in an Ogg container. 32 kb/s is plenty for one voice. */
export const opusEncoder = (env: Environment): Encode => ffmpegEncoder(env, ["-c:a", "libopus", "-b:a", "32k", "-f", "ogg"]);

/** Writes MP3, which anything can play, for samples that are only listened to on the laptop. */
export const mp3Encoder = (env: Environment): Encode => ffmpegEncoder(env, ["-c:a", "libmp3lame", "-b:a", "96k", "-f", "mp3"]);

/** Encodes a moment of silence, and rejects as it would with a chapter, so that a long job does not find out at the end. */
export async function checkEncoder(encode: Encode, sampleRate: number): Promise<void> {
  async function* silence() {
    yield new Int16Array(Math.round(sampleRate / 10));
  }
  await encode(silence(), sampleRate);
}

const notInstalled = (error: NodeJS.ErrnoException): never => {
  throw error.code === "ENOENT" ? new Refusal("awen needs ffmpeg to write the audio, and it is not installed.") : error;
};

/** Encodes with the ffmpeg that the environment has. */
const ffmpegEncoder = (env: Environment, format: string[]): Encode => async (samples, sampleRate) => {
  const input = ["-f", "s16le", "-ar", `${sampleRate}`, "-ac", "1", "-i", "pipe:0"];
  const output = [...format, "pipe:1"];
  const ffmpeg = spawn("ffmpeg", ["-v", "error", ...input, ...output], { env });
  const ended = once(ffmpeg, "close").catch(notInstalled);
  let failure: { error: unknown } | undefined;
  async function* watched(): AsyncGenerator<Int16Array> {
    try {
      yield* samples;
    } catch (error) {
      failure = { error };
      throw error;
    }
  }
  // A step apart, because when ffmpeg stops listening the pipe throws its complaint into whatever it reads from.
  async function* bytes(): AsyncGenerator<Buffer> {
    for await (const { buffer, byteOffset, byteLength } of watched()) yield Buffer.from(buffer, byteOffset, byteLength);
  }
  const [closed, written, audio, complaint] = await Promise.allSettled([
    ended,
    pipeline(Readable.from(bytes()), ffmpeg.stdin),
    buffer(ffmpeg.stdout),
    text(ffmpeg.stderr),
  ]);
  if (failure) throw failure.error;
  if (closed.status === "rejected") throw closed.reason;
  const code = closed.value[0] as number | null;
  // When ffmpeg fails it also stops listening, and that is not what went wrong.
  if (code !== 0) {
    const said = complaint.status === "fulfilled" && complaint.value.trim();
    throw new Refusal(said ? `ffmpeg could not write the audio: ${said}` : "ffmpeg stopped before writing all the audio.");
  }
  if (written.status === "rejected") throw written.reason;
  if (audio.status === "rejected") throw audio.reason;
  return audio.value;
};
