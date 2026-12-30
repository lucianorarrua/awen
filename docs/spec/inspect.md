# Inspecting a book

`inspect <book.epub>` shows the sections of a book and lets a person choose which to narrate. It is the first step for every Book, and its choice is kept, so later steps do not ask again.

## What it shows

- The Book's title and language.
- Every section in reading order: whether it is narrated, how many words would be read aloud, its title, and how many footnotes, images, tables and formulas it has.
- Warnings, with totals for the whole Book: footnotes are skipped; images, their captions, tables and formulas are not read aloud, and formulas leave gaps in the sentences around them.

A footnote is what the file says is one, a block styled as one, or one of two blocks that link to each other through a number. If both links are numbers, the note is the block that starts with one, whichever comes first; when both start with one, or neither does, it is not clear which is the note, and both are read. If what links back is something else, such as "↩", the note is the block that the number links to, as long as it comes later or starts with the number. A block with a heading, or that the contents list, is never taken for a footnote because of its links.

An image with `role="presentation"` is not counted. A formula drawn as an image, SVG included, counts as a formula only if the file says it is one; otherwise it is an image. A table with `role="presentation"`, with headings, or with no row that has text in two cells, is taken as a way to place text on the page, so it is read and not counted.

## Sections

A section starts at every place that the book's contents point to, nested entries included. An entry that points to a place that does not exist counts as pointing to the start of its page. When several entries point to the same place there is one section, with the title of the first of them that is not left out by its title or named after the book or its author, or of the first one when all are. A file with no contents has one section per page.

The contents often forget something, so a section also starts at:

- a preface, contents page or similar with its own heading of level 1 or 2
- a preface, foreword, introduction, prologue, epilogue, afterword, dedication or epigraph with a heading of level 3 to 6, when it would otherwise be left out with what comes before it
- a line that only says "Contents", "Table of contents" or "Transcriber's note"
- a heading in the middle of a page that ends one of these when it is left out: one of the same level or higher, or any heading when it started without one
- text before the first entry
- a page that says what it is, or one outside the reading order
- a page with a heading that comes after a section that is left out, or after a cover or title page
- the notices that Project Gutenberg adds

Any other page that the contents do not mention continues the section before it. One with nothing in it, not even an image or a formula, is not shown.

The title of a section is that of its contents entry. Without one, it is the first line of its text, cut at 50 visible characters: an accented letter or an emoji made of several counts as one. A section with no text is called "Cover" when it is the first and "Images" otherwise, and the notices of Project Gutenberg are called "Project Gutenberg header" and "Project Gutenberg footer".

## What it proposes

The first of these that applies decides, looking at the whole section, with the pages that continue it:

1. A section with nothing to read is left out, and cannot be chosen. A page outside the reading order is left out.
2. What the file says the section is (`epub:type`, `role`).
3. Its title, as in the table below, with two exceptions. A list of links, as in rule 5, is left out even when its title says to narrate it, because a contents page can start with the name of what it lists first, such as "Preface". A cover, title page or half title of 500 words or more is not left out by its title, because it has more in it than that.
4. A section listed inside one that is left out by its title, such as an appendix, is left out. This does not hold inside a cover, title, copyright or contents page, because some books list their chapters there.
5. A list of ten or more links that make up over half of its words is left out.
6. A section of under 200 words named after the book or its author is a title page, and is left out.
7. Text of under 500 words before the first entry of the contents is left out.
8. Everything else is narrated.

| Narrated | Left out |
|---|---|
| chapters and parts, foreword, preface, introduction, prologue, epilogue, afterword, dedication, epigraph | cover, title page, half title, copyright, imprint, contents, lists of illustrations, tables and the like, index, colophon, notes, acknowledgments, appendix, glossary, bibliography, about the author or publisher, also by, Project Gutenberg notices |

Titles are recognized in English only. In other languages, rules 2, 5, 6 and 7 still apply.

## Choosing

In a terminal, every section can be marked or unmarked, starting from the saved choice, or from the proposal the first time. At least one has to be chosen. Confirming saves the choice. Cancelling changes nothing.

Without a terminal, it shows the list with the saved choice or the proposal, says which of the two it is, and saves no choice.

The choice belongs to the Book, not to the file. Another copy of the same Book can be divided into other sections. Each one takes the saved answer when every section it overlaps had the same one. When they differ, it gets the proposal, and the person is told to check.

## When it cannot go on

| Situation | What it says |
|---|---|
| There is no file | that, and the full path where it looked |
| It is a folder | that, and its full path |
| It is not an EPUB | that, and whether it looks like a PDF |
| It has copy protection | that, whose it is when known (Adobe, Apple, Kobo, Readium LCP, a password), and that a copy without protection is needed |
| It is damaged | what is wrong: empty, incomplete, not a valid ZIP, which part is missing or corrupt, or what it has too much of |
| It has no text to read | that its pages may be images |
| The saved choice cannot be read | where it is, and to fix or delete it. It is never replaced |

Hidden (obfuscated) fonts are not copy protection. A missing image, or a few bytes after the end of the file, are not damage. Control characters in the text of a book are never sent to the terminal, and neither are those that change the direction of the text (U+061C, U+200E, U+200F, U+202A to U+202E, U+2066 to U+2069). Emoji are shown without what joins them or changes their color or style (U+200D between emoji, skin tones, U+FE0F), because terminals do not agree on how wide those are, and accents and Korean letters are shown composed. This only changes what is on screen.

A file made to exhaust the computer counts as damaged. The limits are far above any real book:

- 20 MB for one page, or any other file inside that has to be read
- 50 MB for all of them together
- 1,000 elements inside each other
- 5 million elements, pieces of text and comments in all
- no author (`creator`) or role (`meta` with `property="role"`) inside another author or role, in the file that describes the book

A MB is a million bytes, uncompressed. Images, fonts and sound are not read, so they do not count.

It exits with 0 when it finishes, 1 when it cannot, 2 when it was called wrongly, and 130 when the person cancels.

## What it keeps

Everything is in the user's data folder, never next to the program: the folder in `AWEN_DATA_DIR`, or `awen` inside `XDG_DATA_HOME` when that is an absolute path, or `~/.local/share/awen`. Each Book has a folder there, `books/<fingerprint>/`:

- `book.json`: title, authors, language and sections, each with its position, word count and [sentences](book-text.md), grouped by paragraph. It is written again on every run.
- `choice.json`: what the person decided about each section that has something to read, with its position. It is only written when they confirm.
