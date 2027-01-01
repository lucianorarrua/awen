import type { BookReader } from "../ports.ts";
import { openArchive } from "./archive.ts";
import { readPackage } from "./package.ts";
import { splitSections } from "./sections.ts";

export const epubReader: BookReader = {
  async read(path) {
    const book = await readPackage(await openArchive(path));
    return { title: book.title, authors: book.authors, language: book.language, sections: splitSections(book), cover: book.cover, image: book.image };
  },
};
