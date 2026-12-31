/** 16-bit PCM with one channel, which is all that passes between the parts of the pipeline. */
export function wav(samples: Int16Array, sampleRate: number): Buffer {
  const data = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // one channel
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

/** Undefined when it is not a whole file of that kind. */
export function readWav(file: Buffer): { samples: Int16Array; sampleRate: number } | undefined {
  if (file.toString("latin1", 0, 4) !== "RIFF" || file.toString("latin1", 8, 12) !== "WAVE") return undefined;
  let sampleRate: number | undefined;
  for (let at = 12; at + 8 <= file.length; ) {
    const [name, size] = [file.toString("latin1", at, at + 4), file.readUInt32LE(at + 4)];
    const start = at + 8;
    if (start + size > file.length) return undefined;
    if (name === "fmt ") {
      if (file.readUInt16LE(start) !== 1 || file.readUInt16LE(start + 2) !== 1 || file.readUInt16LE(start + 14) !== 16) return undefined;
      sampleRate = file.readUInt32LE(start + 4);
    }
    // Copied, because samples have to start at an even place in memory.
    if (name === "data" && sampleRate) return { samples: new Int16Array(new Uint8Array(file.subarray(start, start + size - (size % 2))).buffer), sampleRate };
    at = start + size + (size % 2);
  }
  return undefined;
}
