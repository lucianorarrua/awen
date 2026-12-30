/** What a section's title says about narrating it. The first match wins. */
const NAMES: [pattern: RegExp, narrate: boolean][] = [
  [/^(preface|foreword)\b/, true],
  [/^(introduction( by .*)?|prologue|epilogue|afterword|dedication|epigraph)$/, true],
  [/^((front |back |book )?cover( page| image)?|(half ?)?title ?page|half ?title|imprint|colophon)$/, false],
  [/^(un)?copyright( (page|notice|information|statement|\d{4}\b.*))?$/, false],
  [/^((detailed|brief|short|full|analytical) )?contents( page)?$|^contents (of|volume|vol|book|part)\b|^(list|table) of (contents|illustrations|tables|figures|plates|maps|cantos)$/, false],
  [/^(the |general |subject )*index$|^index (of|to)\b/, false],
  [/^((end|foot)?notes|transcribers? notes?|acknowledge?ments?|glossary|(select )?bibliography)$/, false],
  [/^appendix\b|^about the (author|publisher)$|^also by\b/, false],
  [/^(the )?(full )?project gutenberg\b/, false],
];

export const plain = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();

/** Whether what is listed under a title is left out with it. Chapters are often listed under the contents or title page. */
export const leavesOutItsParts = (title: string): boolean => narrateByName(title) === false && !/\b(contents|cover|title|copyright)\b/.test(plain(title));

/** Undefined when the title does not decide. */
export function narrateByName(title: string): boolean | undefined {
  const name = plain(title);
  return NAMES.find(([pattern]) => pattern.test(name))?.[1];
}
