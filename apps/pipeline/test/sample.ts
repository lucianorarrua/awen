import { writePackage } from "../src/book-package.ts";
import { narrateChapter } from "../src/chapter.ts";
import { toBook } from "../src/book.ts";
import { epubReader } from "../src/epub/reader.ts";
import { progressIn } from "../src/files.ts";
import { illustrating } from "../src/illustrations.ts";
import { imagePreparer } from "../src/images.ts";
import { opusEncoder } from "../src/opus.ts";
import type { ContextualTranslation } from "../src/ports.ts";
import { epub } from "./make-epub.ts";
import { save, tempFolder } from "./run.ts";
import { silence } from "./silence.ts";

/** The sample package that every program tests with. Made again with `pnpm sample` when the format changes. */
export const SAMPLE = new URL("../../../docs/spec/cases/sample.awen", import.meta.url);

const cover = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAADwAAABaCAMAAADTj8UHAAAACXBIWXMAAAABAAAAAQBPJcTWAAADAFBMVEUAAAAkAABIAABsAACQAAC0AADYAAD8AAAAJAAkJABIJABsJACQJAC0JADYJAD8JAAASAAkSABISABsSACQSAC0SADYSAD8SAAAbAAkbABIbABsbACQbAC0bADYbAD8bAAAkAAkkABIkABskACQkAC0kADYkAD8kAAAtAAktABItABstACQtAC0tADYtAD8tAAA2AAk2ABI2ABs2ACQ2AC02ADY2AD82AAA/AAk/ABI/ABs/ACQ/AC0/ADY/AD8/AAAAFUkAFVIAFVsAFWQAFW0AFXYAFX8AFUAJFUkJFVIJFVsJFWQJFW0JFXYJFX8JFUASFUkSFVISFVsSFWQSFW0SFXYSFX8SFUAbFUkbFVIbFVsbFWQbFW0bFXYbFX8bFUAkFUkkFVIkFVskFWQkFW0kFXYkFX8kFUAtFUktFVItFVstFWQtFW0tFXYtFX8tFUA2FUk2FVI2FVs2FWQ2FW02FXY2FX82FUA/FUk/FVI/FVs/FWQ/FW0/FXY/FX8/FUAAKokAKpIAKpsAKqQAKq0AKrYAKr8AKoAJKokJKpIJKpsJKqQJKq0JKrYJKr8JKoASKokSKpISKpsSKqQSKq0SKrYSKr8SKoAbKokbKpIbKpsbKqQbKq0bKrYbKr8bKoAkKokkKpIkKpskKqQkKq0kKrYkKr8kKoAtKoktKpItKpstKqQtKq0tKrYtKr8tKoA2Kok2KpI2Kps2KqQ2Kq02KrY2Kr82KoA/Kok/KpI/Kps/KqQ/Kq0/KrY/Kr8/KoAAP8kAP9IAP9sAP+QAP+0AP/YAP/8AP8AJP8kJP9IJP9sJP+QJP+0JP/YJP/8JP8ASP8kSP9ISP9sSP+QSP+0SP/YSP/8SP8AbP8kbP9IbP9sbP+QbP+0bP/YbP/8bP8AkP8kkP9IkP9skP+QkP+0kP/YkP/8kP8AtP8ktP9ItP9stP+QtP+0tP/YtP/8tP8A2P8k2P9I2P9s2P+Q2P+02P/Y2P/82P8A/P8k/P9I/P9s/P+Q/P+0/P/Y/P/8/P+BTFLuAAAA/ElEQVR4nO2YPQ6DMAyFQWIwYw/RO2QiuQfdqh6LG/QOJBuciIy101aqCD/GCx2sp/AkBscvX7K4vLhgvSMd9wpX6UgCr95VZKqwRi1dlTTvd2dRXvJTM7/7vxoovIE4MLydc8b/wF0Z51QzkvY9yzzV5jHhd4LYbfrTQMZ5NGD7JjTe+sZveMC9M87YU+Dwpc4zzpjF9gy2i5nxHDsOWzrvjPNAmRn3GbsusvecMjPuc1zhLM+MnCWZfzgz3jEoZ+WsnJWzclbOylk5K2flrJyVs3L+Q86pdtK6r3F2bX0D0rYvcy7Gzxxkz5c4y+ckdwbjuXQedjzzSXPPFwTta/5mDxxGAAAAAElFTkSuQmCC", "base64");

/** Drawn for this sample, with no blank margins, so that they are packaged byte by byte whatever the version of ffmpeg. */
const formula = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAYAAADgdz34AAAAx0lEQVR42mNgoBAICgoaAPF9IP6PhM8DsQADlQx/j2Y4dSwBalZAM7wfiBugNExsPzUsAOEANLn1MEsoDSKQJQpoYgIgl1PsAxwWCkDDHh5s1DRcAc3w+dQ0HD01NVDTcAc0wxOoaXgClrTfgIQVQIrmQ12QQKSB76F6FHBkMGT8noFY76G59j2WFIMNr8fmzQQigiKB0rBMoJrh+AyimuF4LPlP9eSHwxKapm2au55m4Z9A0xRElzxAFUvILSpIsYCswo5Y8wEGRcHpo9KqsgAAAABJRU5ErkJggg==", "base64");
const figure = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAEAAAAAoCAYAAABOzvzpAAABYklEQVR42uWa0Q2CQAyGGQE2cAAeGMFRGIER3IARGMHEBRyBERjhRsDWVEOwwAHCtb1L/geTA/N9pTZcTLIsazFJROuR5yXm/QHge0wk4AWkhfSUMgoBAJpC6gF4PAIA8grpRuAOcjPdAlT1O1P1J+Ty3WhRAP3IOabq5c9mSwKwslThcdXxSUjZi6wIwJ5mqo69f529ULsAZrR9Uk9W3YKAmdGGMgrvG2kUsDja1ixNArxHm0UBq0abJQGbRpsVAZtHmwUBANlsHm3aBTDw60abZgEMfHPoF0oScDq8JAFB4KUICAYvQUBQ+NACgsOHFCACPpQAMfAhBIiCP1uAOPizBNCrbCcO/mgBE+By4I8SMAPe7T7AkCxAFfg/BagE3yOADifxZLZSC+4jYARa09mcY4D1gXMC6FH2AdUPPhZA8L7AjiTVasE9BQxBK2qHNLG0mBawCbokINK0Cf1NLloBL9lk4mU1Pl0pAAAAAElFTkSuQmCC", "base64");

/** The start of three chapters of Lewis Carroll's book of 1865, which is in the public domain. What comes after his text in the second one was written for this sample. */
const pages = {
  "title.xhtml": "<h1>Alice’s Adventures in Wonderland</h1><p>by Lewis Carroll</p>",
  "1.xhtml": `<h2>Down the Rabbit-Hole</h2>
    <p>Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do: once or twice she had peeped into the book her sister was reading, but it had no pictures or conversations in it, “and what is the use of a book,” thought Alice “without pictures or conversations?”</p>
    <p>There was nothing so <i>very</i> remarkable in that; nor did Alice think it so <i>very</i> much out of the way to hear the Rabbit say to itself, “Oh dear! Oh dear! I shall be late!”</p>`,
  "2.xhtml": `<h2>The Pool of Tears</h2>
    <p>“Curiouser and curiouser!” cried Alice (she was so much surprised, that for the moment she quite forgot how to speak good English).</p>
    <p>“Oh, my poor little feet, I wonder who will put on your shoes and stockings for you now, dears?”</p>
    <p>If the pool is <img src="formula.png" alt="x squared"/> feet wide, she can swim it.</p>
    <figure><img src="figure.png" alt="A red line that goes up"/><figcaption>The pool, in feet<sup>2</sup></figcaption></figure>
    <table><tr><th>Cried</th><th>Tears</th></tr><tr><td>at first</td><td>12</td></tr><tr><td>in the end</td><td>10<sup>7</sup></td></tr></table>`,
  "3.xhtml": `<h2>A Caucus-Race and a Long Tale</h2>
    <p>They were indeed a queer-looking party that assembled on the bank.</p>`,
};
const titles = ["Title page", "Down the Rabbit-Hole", "The Pool of Tears", "A Caucus-Race and a Long Tale"];

/**
 * Written by hand, by the position of each sentence. Between them they have what a reader has to tell apart: an expression
 * together and one with its parts apart, words with no meaning of their own, a sentence whose words were not translated
 * and, where there is nothing here, sentences with no translation at all.
 */
const translations = new Map<number, ContextualTranslation>([
  [43, {
    translation: "Por la madriguera del conejo",
    wordTranslations: [
      { words: [0], translation: "por (hacia abajo)", pronunciation: "daʊn" },
      { words: [2], translation: "madriguera del conejo", pronunciation: "ˈræbɪt həʊl" },
    ],
  }],
  [307, { translation: "No había nada muy extraordinario en eso; ni a Alicia le pareció tan raro oír que el Conejo se decía a sí mismo: «¡Ay, Dios mío!" }],
  [419, { translation: "¡Ay, Dios mío!", wordTranslations: [{ words: [0, 1], translation: "ay, Dios mío", pronunciation: "əʊ dɪə" }] }],
  [426, {
    translation: "¡Voy a llegar tarde!»",
    wordTranslations: [
      { words: [0], translation: "yo", pronunciation: "aɪ" },
      { words: [1, 2], translation: "voy a llegar", pronunciation: "ʃəl bi" },
      { words: [3], translation: "tarde", pronunciation: "leɪt" },
    ],
  }],
  [454, {
    translation: "«¡Cada vez más rarísimo!», exclamó Alicia (estaba tan sorprendida que por un momento se olvidó por completo de hablar bien).",
    wordTranslations: [
      { words: [0, 1, 2], translation: "cada vez más rarísimo", pronunciation: "ˈkjʊəriəsər ənd ˈkjʊəriəsə" },
      { words: [3], translation: "exclamó", pronunciation: "kraɪd" },
      { words: [4], translation: "Alicia", pronunciation: "ˈælɪs" },
      { words: [5], translation: "ella", pronunciation: "ʃi" },
      { words: [6], translation: "estaba", pronunciation: "wəz" },
      { words: [7, 10], translation: "tan… que", pronunciation: "səʊ ðət" },
      { words: [8, 9], translation: "sorprendida", pronunciation: "mʌtʃ səˈpraɪzd" },
      { words: [11, 12, 13], translation: "por un momento", pronunciation: "fə ðə ˈməʊmənt" },
      { words: [14], translation: "ella", pronunciation: "ʃi" },
      { words: [15], translation: "por completo", pronunciation: "kwaɪt" },
      { words: [16], translation: "se olvidó", pronunciation: "fəˈɡɒt" },
      { words: [17], translation: "de cómo", pronunciation: "haʊ" },
      { words: [19], translation: "hablar", pronunciation: "spiːk" },
      { words: [20], translation: "buen", pronunciation: "ɡʊd" },
      { words: [21], translation: "inglés", pronunciation: "ˈɪŋɡlɪʃ" },
    ],
  }],
]);

/** Writes a package with the first two of its three chapters. Its audio is silence, so that no voice goes in the repository. */
export async function makeSample(path: string): Promise<void> {
  const book = epub({
    title: "Alice’s Adventures in Wonderland",
    pages,
    contents: Object.keys(pages).map((page, i) => `<li><a href="${page}">${titles[i]}</a></li>`).join(""),
    manifest: '<item id="cover" href="cover.png" media-type="image/png" properties="cover-image"/>',
    files: { "OEBPS/cover.png": cover, "OEBPS/formula.png": formula, "OEBPS/figure.png": figure },
  });
  const content = await epubReader.read(await save(book));
  const full = toBook(content);
  // Everything but the title page is narrated.
  const allChapters = full.sections.slice(1);
  const chapters = allChapters.slice(0, 2);
  const illustrated = await illustrating({ book: full, chapters, image: content.image, prepare: imagePreparer(process.env), progress: progressIn(await tempFolder()) });
  await writePackage(path, {
    book: full,
    allChapters,
    chapters: new Map(await Promise.all(chapters.map(async (chapter) => [chapter, await narrateChapter(chapter, silence, opusEncoder(process.env))] as const))),
    details: { language: "en", translationLanguage: "es", cover: await content.cover(), binding: "woven" },
    translationOf: (at) => translations.get(at),
    illustrationsOf: illustrated.of,
  });
}
