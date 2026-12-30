import { spawn } from "node:child_process";
import { once } from "node:events";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { buffer, text } from "node:stream/consumers";
import { Refusal } from "./ports.ts";

export type Environment = Record<string, string | undefined>;

/** Turns one channel of samples into Opus in an Ogg container, with ffmpeg. */
export async function encodeOpus(samples: AsyncIterable<Int16Array>, sampleRate: number, env: Environment): Promise<Buffer> {
  const input = ["-f", "s16le", "-ar", `${sampleRate}`, "-ac", "1", "-i", "pipe:0"];
  // 32 kb/s is plenty for one voice.
  const output = ["-c:a", "libopus", "-b:a", "32k", "-f", "ogg", "pipe:1"];
  const ffmpeg = spawn("ffmpeg", ["-v", "error", ...input, ...output], { env });
  const ended = once(ffmpeg, "close").catch((error: NodeJS.ErrnoException) => {
    throw error.code === "ENOENT" ? new Refusal("awen needs ffmpeg to write the audio, and it is not installed.") : error;
  });
  const [closed, written, audio, complaint] = await Promise.allSettled([
    ended,
    pipeline(Readable.from(bytesOf(samples)), ffmpeg.stdin),
    buffer(ffmpeg.stdout),
    text(ffmpeg.stderr),
  ]);
  if (closed.status === "rejected") throw closed.reason;
  const code = closed.value[0] as number | null;
  // When ffmpeg fails it also stops listening, so its own words come first.
  if (code !== 0 && complaint.status === "fulfilled" && complaint.value) throw new Refusal(`ffmpeg could not write the audio: ${complaint.value.trim()}`);
  if (written.status === "rejected") throw written.reason;
  if (audio.status === "rejected") throw audio.reason;
  if (code !== 0) throw new Refusal("ffmpeg stopped before writing all the audio.");
  return audio.value;
}

async function* bytesOf(samples: AsyncIterable<Int16Array>): AsyncGenerator<Buffer> {
  for await (const { buffer, byteOffset, byteLength } of samples) yield Buffer.from(buffer, byteOffset, byteLength);
}
