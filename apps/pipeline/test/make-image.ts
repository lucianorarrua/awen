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

/** Every tone from dark to light, as a photograph has. */
export const photo = (width: number, height: number): Buffer => png(width, height, (x, y) => [(255 * x) / width, (255 * y) / height, 128]);

/** The same in each format, as ffmpeg writes it: 40 by 20, white, with a red box of 12 by 6 at 10, 5. */
export const FORMATS = {
  jpg: Buffer.from("/9j/4AAQSkZJRgABAgAAAQABAAD/2wBDAAgEBAQEBAUFBQUFBQYGBgYGBgYGBgYGBgYHBwcICAgHBwcGBgcHCAgICAkJCQgICAgJCQoKCgwMCwsODg4RERT/xABoAAEBAQAAAAAAAAAAAAAAAAAABgcBAQEBAAAAAAAAAAAAAAAAAAAEBhAAAQMFAAMBAAAAAAAAAAAAAQMEAAUCBhITITEHEREAAAUEAgMBAAAAAAAAAAAAAQMAAgQSBRETBiEHYUEx/8AAEQgAFAAoAwESAAISAAMSAP/aAAwDAQACEQMRAD8A3+IREUPl/wByoOHZE9obqmVJws04bqolvyu7N0lxrurbd4tUAP6PYMZf8NoOY5E9rjqp1Jus74bpIhvyt4t0kBruldd5tTBP6fZMil3wiHIeQ4oxwspyIU47aDvo+0l2MiZIee40xovpyAU46aDfoelp+PeLrryOzxroROhElyNtLDd1bdRzyhzSWIdiwRDA/ice8o3XjtnjWsiDCOLj7aXm7q3bTnmjmkwA6F4gGA/ExD7lQcxyJlQ2tMqTdZ330VWLflbxbqrnbRW67zamQPweyIxD4bQcOyJlXGtTqThZp30SWDfld2bqoHbRK27xaoSPw+wIiXwiZIYQ0oxovqwI046aLvg+kiWMiHIYe00xwsqwA047aLfge05D4uuvHLPJuh86EcXH1VMK3Vu2nMKDFRYB0LwEcj+JyHyjdeRWeTaz4MIkuRqqeVurbqOYaGKjBDsWAA5D8VxEtRZhEiEREiEREiEREiEREiEREiERF//Z", "base64"),
  gif: Buffer.from("R0lGODlhKAAUAPcfMQAAACQAAEgAAGwAAJAAALQAANgAAPwAAAAkACQkAEgkAGwkAJAkALQkANgkAPwkAABIACRIAEhIAGxIAJBIALRIANhIAPxIAABsACRsAEhsAGxsAJBsALRsANhsAPxsAACQACSQAEiQAGyQAJCQALSQANiQAPyQAAC0ACS0AEi0AGy0AJC0ALS0ANi0APy0AADYACTYAEjYAGzYAJDYALTYANjYAPzYAAD8ACT8AEj8AGz8AJD8ALT8ANj8APz8AAAAVSQAVUgAVWwAVZAAVbQAVdgAVfwAVQAkVSQkVUgkVWwkVZAkVbQkVdgkVfwkVQBIVSRIVUhIVWxIVZBIVbRIVdhIVfxIVQBsVSRsVUhsVWxsVZBsVbRsVdhsVfxsVQCQVSSQVUiQVWyQVZCQVbSQVdiQVfyQVQC0VSS0VUi0VWy0VZC0VbS0Vdi0Vfy0VQDYVSTYVUjYVWzYVZDYVbTYVdjYVfzYVQD8VST8VUj8VWz8VZD8VbT8Vdj8Vfz8VQAAqiQAqkgAqmwAqpAAqrQAqtgAqvwAqgAkqiQkqkgkqmwkqpAkqrQkqtgkqvwkqgBIqiRIqkhIqmxIqpBIqrRIqthIqvxIqgBsqiRsqkhsqmxsqpBsqrRsqthsqvxsqgCQqiSQqkiQqmyQqpCQqrSQqtiQqvyQqgC0qiS0qki0qmy0qpC0qrS0qti0qvy0qgDYqiTYqkjYqmzYqpDYqrTYqtjYqvzYqgD8qiT8qkj8qmz8qpD8qrT8qtj8qvz8qgAA/yQA/0gA/2wA/5AA/7QA/9gA//wA/wAk/yQk/0gk/2wk/5Ak/7Qk/9gk//wk/wBI/yRI/0hI/2xI/5BI/7RI/9hI//xI/wBs/yRs/0hs/2xs/5Bs/7Rs/9hs//xs/wCQ/ySQ/0iQ/2yQ/5CQ/7SQ/9iQ//yQ/wC0/yS0/0i0/2y0/5C0/7S0/9i0//y0/wDY/yTY/0jY/2zY/5DY/7TY/9jY//zY/wD8/yT8/0j8/2z8/5D8/7T8/9j8//z8/yH/C05FVFNDQVBFMi4wAwEAAAAh+QQEBAAfACwAAAAAKAAUAAAIUAD/CRxIsKDBgwgTKlzIsKHDhxAjRrz1qqLFi68kKjzAsaNHjhoTfhx5ICRCkh9NHkTpUaVBlh1dFoQJUuZAihgx2tzJs6fPn0CDCh1KFGFAADs=", "base64"),
  webp: Buffer.from("UklGRkwAAABXRUJQVlA4TD8AAAAvJ8AEABcgEEjyx1lwDQFJIv2/HAgEkvx1Bnz+w94SKGokSdkjf4z+cHTu6+4ERPR/AtLFA+icIbLvDKBzvwUA", "base64"),
  png: inked(40, 20, { left: 10, top: 5, width: 12, height: 6 }, [255, 0, 0], WHITE),
};
