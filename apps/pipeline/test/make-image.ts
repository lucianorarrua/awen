import { crc32, deflateSync } from "node:zlib";

export type Color = [red: number, green: number, blue: number, alpha?: number];
export const CLEAR: Color = [0, 0, 0, 0];
export const BLACK: Color = [0, 0, 0];
export const WHITE: Color = [255, 255, 255];
export const RED: Color = [200, 30, 30];

/** Writes a PNG with nothing of the pipeline, from the color of each point. */
export function png(width: number, height: number, colorAt: (x: number, y: number) => Color): Buffer {
  const rows = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const [red, green, blue, alpha = 255] = colorAt(x, y);
    rows.set([red, green, blue, alpha], y * (1 + width * 4) + 1 + x * 4);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const chunk = (name: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(name, "latin1"), data]);
    const [length, check] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    check.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, check]);
  };
  return Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

/** Ink in a box, with a margin around it. */
export const inked = (width: number, height: number, box: { left: number; top: number; width: number; height: number }, ink: Color, ground: Color): Buffer =>
  png(width, height, (x, y) => (x >= box.left && x < box.left + box.width && y >= box.top && y < box.top + box.height ? ink : ground));

/** A JPEG as a camera leaves it, which says how it has to be turned to be upright. */
export function turned(jpeg: Buffer, orientation: number, order: "II" | "MM" = "MM"): Buffer {
  const little = order === "II";
  const number = (size: 2 | 4, value: number) => {
    const bytes = Buffer.alloc(size);
    if (little) bytes.writeUIntLE(value, 0, size);
    else bytes.writeUIntBE(value, 0, size);
    return bytes;
  };
  const entry = (tag: number, value: number) => [number(2, tag), number(2, 3), number(4, 1), number(2, value), number(2, 0)];
  const exif = Buffer.concat([Buffer.from(`Exif\0\0${order}`, "latin1"), number(2, 42), number(4, 8), number(2, 2), ...entry(0x0100, 7), ...entry(0x0112, orientation), number(4, 0)]);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(exif.length + 2);
  return Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1]), length, exif, jpeg.subarray(2)]);
}

/** Every tone from dark to light, as a photograph has. */
export const photo = (width: number, height: number): Buffer => png(width, height, (x, y) => [(255 * x) / width, (255 * y) / height, 128]);

/** The same in each format, as ffmpeg writes it: 40 by 20, white, with a red box of 16 by 10 at 10, 5. */
export const FORMATS = {
  jpg: Buffer.from("/9j/4AAQSkZJRgABAgAAAQABAAD/2wBDAAgEBAQEBAUFBQUFBQYGBgYGBgYGBgYGBgYHBwcICAgHBwcGBgcHCAgICAkJCQgICAgJCQoKCgwMCwsODg4RERT/xACCAAEBAQEBAAAAAAAAAAAAAAAABgcIBQEBAQEBAQEAAAAAAAAAAAAAAAYFBAcDEAABAwMEAQIHAQAAAAAAAAACAwQBAAURBhMSIQcVItXUlJVWFhhVEQABBAEDAgMHBQEAAAAAAAABAgMEAAUREiEGEzEHFJMWVNMyURfUldKSU1X/wAARCAAUACgDARIAAhIAAxIA/9oADAMBAAIRAxEAPwDf6UqqsbqvzhpPR9/eWN+yvarlpsbhtkGZoTvIJrjwJV+kc4BQYLIR7s4zHdZ55k0jqy6eSL47YWC9vWyvp+24bW54ugpwtzUC4KpIkBcTEhLE9FExPcVxys5EhyFsOIeKkbdSlKCnlIVxq4D4H7XOzMSW7kn1tx3lpPb0UltaknRtI4IGnjaTA+V+f6ixMfKRZOMbZkd3Yl92Ql0dt1bR3BuK4n6kEjRR40tf5cdQ4CD0Zi48rLYyM8j1e9l+ZHadRumPqG5DjgUNUkEajkEG2X9LaF/ztSfS2/4pWS/oOuvxXUn2i4fL12+8sH/OT/Vv5tyfQTvhZPsXP42c/CvVPxmG9vL/AENv/ezpb/vYb9wifOvRmlNSsdYWBnfGCblJs739sHIpgvGyuogXMUlVQjJplI4OfbjOJ6ryfDbB/a/G9jaP2rlk5S9Q3G7lFRBdPncXRjzSVETHkBCQ5jsZiY6mqKLJRMjofbCgle7QK0CuFFPOhI8R978cM241jWEOJUhQ7mqVApUNXFHkHnwvjmewsrp3LSMXKWy49H7W9TClqaPcaQ6NpcQ2r6VgHVI51uh5jy4s7rPKSIr7MllfpNjzDiHWl7YbCTtW2Sk6KBB0PBBFp6V1VcOqpSqqqUqqqlKqqpSqqqUqqv8A/9k=", "base64"),
  gif: Buffer.from("R0lGODlhKAAUAPf/Mf8AAP///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////wD/ACH/C05FVFNDQVBFMi4wAwEAAAAh+QQFBAACACwAAAAAKAAUAIH/AAD///8A/wD///8ITAADCBxIsKDBgwgTKlzIsKHDhxAjSpxIEYDFixgzAqBIUKPHixwHfvwYUuBIjyUDnNSYcmXGli5BlowpMyRNizBpptzJs6fPn0B3BgQAOw==", "base64"),
  webp: Buffer.from("UklGRjAAAABXRUJQVlA4TCMAAAAvJ8AEAA8w//M///MfWlDUthHTwZ9x7+47EET0fwLm0Mi7fQA=", "base64"),
  png: inked(40, 20, { left: 10, top: 5, width: 16, height: 10 }, [255, 0, 0], WHITE),
};
