# Inspecting a book

`inspect <book.epub>` shows the sections of a book and lets a person choose which to narrate. It is the first step for every Book, and its choice is kept, so later steps do not ask again.

## What it shows

- The Book's title and language.
- Every section in reading order: whether it is narrated, how many words would be read aloud, its title, and how many footnotes, images, tables and formulas it has.
- Warnings, with totals for the whole Book: footnotes are skipped; images, their captions, tables and formulas are not read aloud, and formulas leave gaps in the sentences around them.

A footnote is what the file says is one, a block styled as one, or a block with a number that links to it and that it links back to. A block with a heading, or that the contents list, is never taken for a footnote because of its links.

An image with `role="presentation"` is not counted. A formula drawn as an image counts as a formula only if the file says it is one; otherwise it is an image. A table that has headings, or no row with text in two cells, is taken as a way to place text on the page, so it is read and not counted.

## Sections

A section starts at every entry of the book's contents, nested ones included. A file with no contents has one section per page.

The contents often forget something, so a section also starts at:

- a preface, contents page or similar with its own heading
- text before the first entry
- a page that says what it is, or one outside the reading order
- a page with a heading that comes after a section that is left out
- the notices that Project Gutenberg adds

Any other page that the contents do not mention continues the section before it.

## What it proposes

The first of these that applies decides:

1. A section with nothing to read is left out, and cannot be chosen. A page outside the reading order is left out.
2. What the file says the section is (`epub:type`, `role`).
3. Its title, as in the table below.
4. A section listed inside one that is left out by its title, such as an appendix, is left out. This does not hold inside a cover, title, copyright or contents page, because some books list their chapters there.
5. A list of ten or more links that make up over half of its words is left out.
6. A section of under 200 words named after the book or its author is a title page, and is left out.
7. Text of under 500 words before the first entry of the contents is left out.
8. Everything else is narrated.

| Narrated | Left out |
|---|---|
| chapters and parts, foreword, preface, introduction, prologue, epilogue, afterword, dedication, epigraph | cover, title page, half title, copyright, imprint, contents, lists of illustrations and tables, index, colophon, notes, acknowledgments, appendix, glossary, bibliography, about the author or publisher, also by, Project Gutenberg notices |

Titles are recognized in English only. In other languages, rules 2, 5, 6 and 7 still apply.

## Choosing

In a terminal, every section can be marked or unmarked, starting from the saved choice, or from the proposal the first time. At least one has to be chosen. Confirming saves the choice. Cancelling changes nothing.

Without a terminal, it shows the list with the saved choice or the proposal, and saves no choice.

The choice belongs to the Book, not to the file. Another copy of the same Book can be divided into other sections. Each one takes the saved answer when every section it overlaps had the same one. When they differ, it gets the proposal, and the person is told to check.

## When it cannot go on

| Situation | What it says |
|---|---|
| There is no file | that, and where it looked |
| It is not an EPUB | that, and whether it looks like a PDF |
| It has copy protection | that, whose it is when known (Adobe, Apple, Kobo, Readium LCP, a password), and that a copy without protection is needed |
| It is damaged | what is wrong: empty, incomplete, not a valid ZIP, or which part is missing or corrupt |
| It has no text to read | that its pages may be images |
| The saved choice cannot be read | where it is, and to fix or delete it. It is never replaced |

Hidden (obfuscated) fonts are not copy protection. A missing image, or a few bytes after the end of the file, are not damage. Control characters in the text of a book are never sent to the terminal.

It exits with 0 when it finishes, 1 when it cannot, 2 when it was called wrongly, and 130 when the person cancels.

## What it keeps

Everything is in the user's data folder, never next to the program: the folder in `AWEN_DATA_DIR`, or `awen` inside `XDG_DATA_HOME` when that is an absolute path, or `~/.local/share/awen`. Each Book has a folder there, `books/<fingerprint>/`:

- `book.json`: title, language and sections, each with its position, word count and [sentences](book-text.md). It is written again on every run.
- `choice.json`: what the person decided about each section that has something to read, with its position. It is only written when they confirm.
