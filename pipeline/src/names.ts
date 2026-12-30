const OPENING = /^((front |back |book )?cover( page| image)?|(half ?)?title ?page|half ?title)$/;

/** What a section's title says about narrating it. The first match wins. */
const NAMES: [pattern: RegExp, narrate: boolean][] = [
  [/^(preface|foreword)\b/, true],
  [/^(introduction( by .*)?|prologue|epilogue|afterword|dedication|epigraph)$/, true],
  [OPENING, false],
  [/^(imprint|colophon)$/, false],
  [/^(un)?copyright( (page|notice|information|statement|\d{4}\b.*))?$/, false],
  [/^((detailed|brief|short|full|analytical) )?contents( page)?$|^contents (of|volume|vol|book|part)\b/, false],
  [/^(list|table) of (contents|illustrations|tables|figures|plates|maps|cantos)(( and)? (illustrations|tables|figures|plates|maps|cantos))*$/, false],
  [/^(the |general |subject )*index$|^index (of|to)\b/, false],
  [/^transcribers? notes?$|^glossary of (terms|words|names|abbreviations)$|^(select|selected|annotated|general) bibliography$/, false],
  [/^((end|foot)?notes|acknowledge?ments?|glossary|bibliography)( and ((end|foot)?notes|acknowledge?ments?|glossary|bibliography|index))*$/, false],
  [/^(end|foot)?notes ((to|on|for) (the )?(chapters?|parts?)\b|to the (introduction|preface|text)$)/, false],
  [/^appendi(x|xes|ces)\b|^about the (authors?|publishers?)$|^also by\b/, false],
  [/^(the )?(full )?project gutenberg\b/, false],
];

export const plain = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();

/** Whether what is listed under a title is left out with it. Chapters are often listed under the contents or title page. */
export const leavesOutNested = (title: string): boolean => narrateByName(title) === false && !/\b(contents|cover|(half)?title(page)?|copyright)\b/.test(plain(title));

/** Whether a title is that of a cover, a title page or a half title. */
export const isOpening = (title: string): boolean => OPENING.test(plain(title));

/** Undefined when the title does not decide. */
export function narrateByName(title: string): boolean | undefined {
  const name = plain(title);
  return NAMES.find(([pattern]) => pattern.test(name))?.[1];
}
