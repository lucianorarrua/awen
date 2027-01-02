# The Book Package

A `.awen` file carries one or more chapters of a Book to the reader, along with the whole Book's details and contents. It is an ordinary ZIP, so any tool opens it once it is renamed to `.zip`. [ADR 0005](../adr/0005-book-package-is-a-zip.md) has the reasons.

How a reader adds a package to its Library is in [library.md](library.md).

This is version 1 of the format. [`schema/index.schema.json`](schema/index.schema.json) and [`schema/chapter.schema.json`](schema/chapter.schema.json) describe its two kinds of JSON file. [`cases/sample.awen`](cases/sample.awen) is a complete package, [explained below](#the-sample).

## What is inside

| File | What it is |
|---|---|
| `awen.json` | The index. It is always there, with this name. |
| `cover.jpg`, `.png`, `.gif` or `.webp` | The cover, if the Book has one. |
| `chapters/<start>.json` | The text of a chapter, its timings and its Contextual Translations. |
| `chapters/<start>.opus` | The audio of that chapter. |
| `images/<start>-<n>.jpg`, `.png`, `.gif` or `.webp` | The images of that chapter. |

The index says where each file is. A reader uses those paths and does not build its own. They are relative to the root of the ZIP, use `/`, and never contain `..`.

JSON is in UTF-8, with no byte order mark. The order of the files in the ZIP means nothing. Audio, cover and images are stored without compression, so a reader can play a chapter from inside the package; it should open them compressed too.

## The index

```json
{
  "version": 1,
  "book": {
    "fingerprint": "1-5f2b0a7c3e1d4986b7a0c5d2e8f1439607b8a9cadbecfd0e1f2a3b4c5d6e7f80",
    "title": "Alice’s Adventures in Wonderland",
    "authors": ["Lewis Carroll"],
    "language": "en",
    "cover": "cover.jpg",
    "binding": "woven"
  },
  "translationLanguage": "es",
  "contents": [
    { "title": "Title page", "start": 0, "end": 42, "words": 7, "narrated": false },
    {
      "title": "Down the Rabbit-Hole",
      "start": 42,
      "end": 9120,
      "words": 2184,
      "narrated": true,
      "chapter": { "text": "chapters/42.json", "audio": "chapters/42.opus", "durationMs": 874200 }
    },
    { "title": "The Pool of Tears", "start": 9120, "end": 18011, "words": 2101, "narrated": true }
  ]
}
```

- `version` is the version of the format.
- `book.fingerprint` [identifies the Book](book-text.md#fingerprint). Two packages with the same one are of the same Book, whatever the rest says.
- `book.authors` can be empty.
- `book.language` is the language of the text, and `translationLanguage` that of the Contextual Translations in this package, which is stated even when it has none yet. Both are [BCP 47](https://www.rfc-editor.org/info/bcp47) tags.
- `book.cover` is absent when the Book has no cover that can be used.
- `book.binding` suggests a Binding by name, and is optional. The names in use are `woven` and `ruled`. Any other is valid: a reader that does not know it acts as if there were none.
- `contents` has every section of the Book in reading order, so all packages of a Book made with the same choice have the same list. `start` and `end` are [positions](book-text.md#positions), and `words` counts what is read aloud.
- `narrated` tells a chapter from a section that was left out. A reader shows a chapter it does not have as missing, and never expects a section that was left out.
- `chapter` is there only for the chapters that this package has, at least one.

A chapter is identified by its `start`. A section with nothing to read can start in the same place, but it is never a chapter.

## A chapter

```json
{
  "blocks": [
    {
      "type": "text",
      "sentences": [
        {
          "at": 42,
          "text": "Alice gave it up.",
          "startMs": 0,
          "endMs": 1240,
          "words": [
            { "from": 0, "to": 5, "startMs": 0, "endMs": 410 },
            { "from": 6, "to": 10, "startMs": 410, "endMs": 720 },
            { "from": 11, "to": 13 },
            { "from": 14, "to": 16, "startMs": 860, "endMs": 1240 }
          ],
          "translation": "Alicia se dio por vencida.",
          "wordTranslations": [{ "words": [1, 3], "translation": "se dio por vencida", "pronunciation": "ɡeɪv ʌp" }]
        }
      ]
    },
    { "type": "image", "image": "images/42-1.jpg", "width": 1120, "height": 840, "description": "Alice beside a small door", "caption": "The little door" },
    {
      "type": "table",
      "caption": "How tall Alice was",
      "rows": [
        { "cells": [{ "text": "After", "header": true }, { "text": "Inches", "header": true }] },
        { "cells": [{ "text": "the bottle" }, { "text": "10" }] },
        { "cells": [{ "text": "the cake" }, { "text": "about 102", "scripts": [{ "from": 8, "to": 9, "type": "sup" }] }] }
      ]
    },
    { "type": "formula", "text": "h = a/b2", "scripts": [{ "from": 7, "to": 8, "type": "sup" }] },
    {
      "type": "text",
      "sentences": [
        {
          "at": 69,
          "text": "Then is the area.",
          "startMs": 1590,
          "endMs": 2600,
          "words": [
            { "from": 0, "to": 4, "startMs": 1590, "endMs": 1900 },
            { "from": 5, "to": 7, "startMs": 1900, "endMs": 2050 },
            { "from": 8, "to": 11, "startMs": 2050, "endMs": 2200 },
            { "from": 12, "to": 16, "startMs": 2200, "endMs": 2600 }
          ],
          "images": [{ "offset": 5, "image": "images/42-2.png", "width": 78, "height": 58, "formula": true, "drawing": true, "pixelsPerEm": 48.33, "description": "x squared" }]
        }
      ]
    }
  ]
}
```

`blocks` are the paragraphs, headings, list items and so on of the chapter, in order. Those with nothing to read aloud are left out, except for what is [shown besides the text](#what-is-shown-besides-the-text): images, tables and formulas. Where each one goes is in [book-text.md](book-text.md#images-tables-and-formulas).

A block of type `text` has one or more [sentences](book-text.md#sentences):

- `at` is the [position](book-text.md#positions) where it starts, and identifies it. It grows from each sentence to the next, and is always inside the chapter.
- `text` is what is shown, and what is read aloud except for its [formulas](formulas.md). `startMs` and `endMs` include the formulas that are read with it, also one that comes after its paragraph, so playing the sentence plays them too. Nothing says which were read: [the time that its words leave over](playback.md#images-tables-and-formulas) tells.
- `startMs` and `endMs` say when it is heard, in milliseconds from the start of the chapter's audio. Sentences do not overlap, but there can be silence between them. Every sentence has both.
- `words` are its words in order, without overlapping. `from` and `to` are how many characters of `text` come before the word starts and before what follows it. They count Unicode code points, like positions, and not UTF-16 units or bytes. What is between two words, such as spaces and most punctuation, belongs to none.
- A word has `startMs` and `endMs`, inside those of its sentence, or neither when it is not known where it was said.

The rest is optional. [Generating](generate.md#translating) writes `translation`, `wordTranslations` and `pronunciation`:

- `translation` is what the sentence means.
- `wordTranslations` has what a word means in this sentence. `words` are its indexes in the sentence's `words`, counted from 0. An expression has several, not always together, and one translation for all. `pronunciation` is in the International Phonetic Alphabet, without slashes. When the list is there, a word that is in none has no meaning of its own, such as an article, or the model gave none for it: the file does not tell them apart. When it is absent, the words of the sentence have not been translated. A reader ignores an entry that names a word the sentence does not have, or one that an earlier entry already has, and keeps the rest.
- `scripts`, `images` and `formulas` are what is shown in the sentence besides its `text`, as follows.

### What is shown besides the text

What a chapter shows apart from its text is its Illustrations: images, tables and formulas. Formulas are [read aloud](formulas.md), and nothing here says what was said. They come with the raised and lowered pieces of its text. None of this has a time, and none of it changes `at`, `text` or `words`.

**Raised and lowered text.** `scripts` says which pieces of a text are superscripts (`sup`) or subscripts (`sub`). `from` and `to` count characters of that text, as in `words`. The text has those characters too, so without `scripts` a power looks like one more digit. A sentence, a cell of a table and a formula can have `scripts`, and a caption has `captionScripts`.

**Images.** `image` is the path of the file. One between two paragraphs is a block of type `image`, and can have a `caption`. One inside a sentence, such as a formula, is in the sentence's `images`, in order, and `offset` is how many characters of `text` come before it. Everything else is optional:

- `description` is for who cannot see it. That of a formula can be [how it is read aloud](formulas.md#in-the-package).
- `width` and `height` are those of the file, in pixels, and the file is upright as it is, so that a reader knows how much room an image takes before opening it.
- `formula` is there, and `true`, when the image is a formula.
- `drawing` is there, and `true`, when it is ink on a plain or transparent ground, and so can take the colors of the page. Without it, it is a photograph or something like one, and its colors are its own.
- `pixelsPerEm` is how many of its pixels are as tall as the size of the text, so that it can be shown at the size that goes with the words: its height in em is `height / pixelsPerEm`. It is there for formulas and for images inside a sentence. It is [worked out from the whole Book](generate.md#images-tables-and-formulas), not said by it.

**Formulas written as text.** One inside a sentence is in the sentence's `formulas`, in order, with its `text`, its `scripts` and its `offset`. One between two paragraphs is a block of type `formula`, with the same but the `offset`, and can have a `caption`. When a formula and an image have the same `offset`, nothing says which comes first, and a reader puts the image first.

**Tables.** A block of type `table` has `rows`, and each row its `cells`, in the order they are seen: the head first and the foot last. It can have a `caption`. A cell has its `text`, which can be empty, and `header` when it names its row or column. `columns` and `rows` are how many it takes when it takes more than one. A row can have no cells of its own, when those above it reach down to it.

**The space around what is inside a sentence.** `text` has its spaces collapsed, so it may have none where an image or a formula touches it: "Let be" with an image at 4 is "Let [image] be". A reader leaves a thin gap between an image or a formula and a letter, a digit or a sign of mathematics such as "=" that touches it, and none before a punctuation mark.

## Audio

One file for each chapter, in Opus, with one channel, in an Ogg container ([RFC 7845](https://www.rfc-editor.org/rfc/rfc7845)). `durationMs` is how long it is once decoded, to the nearest millisecond. No time in the chapter is later than that.

## Versions

`version` is a whole number, and its place in `awen.json` never changes. A reader refuses a package with a version it does not know, and says that it needs to be updated.

A reader ignores fields and types of block that it does not know. So something new that an older reader can ignore does not change the version. Anything that it would get wrong does.

A ZIP without `awen.json` is not a Book Package.

## The sample

[`cases/sample.awen`](cases/sample.awen) is made from the start of three chapters of *Alice's Adventures in Wonderland* (1865), which is in the public domain. Its audio is silence. At the end of the second one there is a little that was written for this sample. It has:

- a title page, which is left out
- two chapters, with their text and audio
- a third chapter that is listed but not in the package
- a cover, and a suggestion of `woven`
- at the end of the second chapter, a formula inside a sentence, as an image, a transparent drawing with a colored line and a caption, and a table with a raised digit
- translations into Spanish, written by hand, of some of its sentences: with an expression whose parts are apart, with words that have no meaning of their own, and one whose words were not translated

The pipeline's tests make it again and compare it with this file, so it is always what the pipeline writes. Every reader has to be able to import it. `pnpm sample`, in `apps/pipeline/`, updates it.
