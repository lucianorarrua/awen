# The text of a Book

Which text a Book has, how it is identified, and how it is divided into sentences. The pipeline and every reader have to agree on this. [`cases/book-text.json`](cases/book-text.json) has shared test cases, explained [below](#shared-cases).

## What counts as text

The text is every piece of text inside the `body` of the EPUB's pages, in the order of its spine, including pages outside the reading order (`linear="no"`). A page listed twice counts once, where it is first listed. A page with no `body` counts whole, and an image listed as a page has no text.

These are left out, with everything inside them: `head`, `script`, `style`, `template`, `svg`, `audio`, `video`, `object`, `iframe`, `nav`, `rt`, `rp`, `annotation`, `annotation-xml`. So are attributes, such as the `alt` of an image.

Pages are read as HTML, whatever they declare, so unclosed tags and named entities such as `&nbsp;` work. What follows differs from what a browser does with HTML. The fingerprint depends on all of it, so a program that reads pages with a browser's parser has to undo each one:

- a tag that closes itself, such as `<title/>` or `<a id="x"/>`, is closed, whichever element it is
- the inside of a CDATA section is text
- prefixes of element names are ignored, so `m:math` is `math`
- anything after `</body>` or `</html>` is left out, a second `body` included
- the inside of a `head` is left out, wherever the `head` is and whatever it holds, even when it is never closed and the page has no `body`
- loose text inside a `table` stays where it is written, not before the table
- the character U+0000 is kept
- an HTML element inside `svg` or `math`, such as `p` or `br`, does not end the drawing or the formula: it belongs to it
- an element left out that is never closed ends where the element around it is closed, and nowhere else
- a `select` keeps the elements inside it, so those that are left out are left out there too
- a `script` ends at the first `</script>`, even after `<!--`
- in a page cut right after `<` and the first letters, or all, of `iframe`, `noembed`, `noframes`, `plaintext`, `script`, `style`, `textarea`, `title` or `xmp`, those letters are text

The encoding of a page is the first of these that can decode all of it: the byte order mark, the XML declaration, UTF-8, the `<meta>` charset, Windows-1252. Without a byte order mark, a declaration of UTF-16 is ignored, because it could not have been read.

The names of encodings are those of the [WHATWG Encoding Standard](https://encoding.spec.whatwg.org/#names-and-labels), where some do not mean what they say: "iso-8859-1" and "us-ascii" are Windows-1252. A name that is not there is ignored. Both declarations are only looked for in the first 1,024 bytes of the page, so a `<meta>` after them is ignored.

Some text is **silent**: it belongs to the Book, and counts for everything below, but is never read aloud as it is written. That is:

- footnotes, and the marks that call them
- tables, except those that only place text on the page
- captions of figures
- formulas written as text (`math`), which are only said in words, [once a person has checked how](formulas.md)
- page numbers of the printed edition

## Canonical text

1. Join all the text, silent text included, with nothing in between.
2. Remove these characters: U+0009 to U+000D, U+0020, U+0085, U+00A0, U+00AD, U+061C, U+1680, U+2000 to U+200B, U+200E, U+200F, U+2028 to U+202F, U+205F, U+2060, U+2066 to U+2069, U+3000, U+FE0E, U+FE0F, U+FEFF.
3. Normalize the result to Unicode NFC.

Case, quotation marks and dashes are kept as they are.

The characters that only set the direction of the text (U+061C, U+200E, U+200F, U+202A to U+202E, U+2066 to U+2069) are removed because nobody sees them, and a copy can have them where another does not. U+200C and U+200D are kept, although they are invisible too: they change the writing in Persian and other languages, and in some emoji.

## Fingerprint

A Book is identified by `1-` followed by the SHA-256 of its canonical text in UTF-8, as 64 lowercase hexadecimal digits. The `1` is the version of these rules. They can never change, because every Book already on a phone would become another one; different rules would need another number.

**It stays the same** when a copy is divided into other files, has other markup, spacing, contents, title or cover, or when other sections are chosen.

**It changes** with any difference in the text, however small: a corrected word, curly quotes instead of straight ones, a visible contents page added by a conversion program, or an image replaced by its description. The notice Project Gutenberg adds to its books is text too, so a copy with a newer date in it is another Book.

**Two texts that differ only in spaces are the same Book**, even when that changes a word, as with "apart" and "a part". So are two that differ only in something left out above, such as a drawing.

## Positions

A position is how many characters (Unicode code points) of canonical text come before a point of the Book, counted from its start and composed on their own. It does not depend on which sections are chosen.

A sentence is identified by the position where it starts. Two copies of a Book with different markup can divide the same text into different sentences, and so can a later version of the pipeline. So a saved position is looked up as the last sentence that starts at or before it, not as an exact match.

## Sentences

Sentences are found inside one block at a time (a paragraph, heading, list item and so on), never across two. Silent text is removed first, U+00AD, U+200B, U+2060 and U+FEFF are dropped, and spaces are collapsed into one.

A sentence ends at `.`, `!`, `?` or `…`, with any closing quotes or brackets, when a space follows. It does not end there when:

- what follows starts with a lowercase letter, a full stop or an ellipsis: “Stop!” he said.
- the full stop belongs to an abbreviation (Mr., Dr., St., Jr., Ph.D., e.g.), to initials (J. R., U.S.), or to a number (No. 5)
- the text before it is only a number, or a word like "Chapter" and a number: "2. The bank", "2.1. The bank"
- the text before it has no letters or digits

A block with no letters or digits, such as `* * *`, has no sentences.

Known mistakes: “Stop!” Mr. Darcy said. is two sentences, and so are "Well . . . I suppose so." and "It was 5 a.m. Monday." A sentence that ends in an abbreviation or an initial is joined to the next. Languages that do not put a space after a sentence, such as Chinese and Japanese, are not supported yet: their sentences come out too long and their word counts too low.

## Images, tables and formulas

An Illustration is what a Book shows apart from its text: an image, a table or a formula. Images are not text, and captions, data tables and `math` are silent. Only formulas are read aloud, [once a person has checked how](formulas.md), and none changes the fingerprint, a position, a sentence or where a section starts. A [Book Package](book-package.md#what-is-shown-besides-the-text) carries them, and a reader shows them, where the Book has them:

- **In a block with sentences**, an image or a `math` goes inside the sentence that holds its point, by how many characters of that sentence come before it. Between two sentences it goes at the start of the next one. After the last one it goes at the end of that one.
- **Anywhere else** it goes between two blocks.
- **In a `figure`**, every image goes between blocks, whatever text is beside it, before that text when it is written before all of it, and after it otherwise. The caption (`figcaption`) goes with the last thing that the figure shows between blocks: an image, a table or a `math`. What is inside the caption does not take it. When the last one of a figure already has the caption of a figure inside it, the two captions are joined. When the figure has nothing between blocks, as one with only a code listing, its caption has nothing to go with. It is left out, and [generating](generate.md#the-report) says so.
- **A data table** goes between blocks, with its `caption`. Images in its cells go between blocks too, after it. A table inside a cell is part of the text of that cell. A table that only places text on the page is read as text.
- **Raised and lowered text** (`sup`, `sub`) keeps its characters in the text and says which they are. One inside another counts as part of the outer one.

These are not carried: images with `role="presentation"`, images in an `object`, the numbers of printed pages, and anything in a footnote or in the mark that calls it. An empty `alt` does not mean that an image is decoration, because many books leave all of them empty.

An image is a **formula** when it is not in a `figure` or a data table, and any of these is true:

- the file says so, with `role="math"` or `data-tex`
- its class, or that of its block, has "math", "formula", "equation" or a word that starts with "equ", other than "equal"
- its block has something else written in it, other than silent text

A `math` element is carried as the image it names (`altimg`), if any. Otherwise it is written as a line of text, when it only has identifiers, numbers, operators, text, rows, subscripts, superscripts, fractions and roots, and no subscript or superscript inside another. In a caption or a cell it goes where it is in the text. A fraction is written as a/b, and a root as √, both with brackets where they would be read as something else without them. Things that would be read as one are written with a space between them. Any other, such as a matrix or a sum with limits above and below, is left out.

An SVG drawing that only holds a JPEG, PNG, GIF or WebP image is carried as that image. Any other is left out, because an EPUB is not trusted and an SVG can carry programs and links.

Known mistakes: a picture that shares its paragraph with text, such as one that the text flows around, is taken for a formula.

## Shared cases

[`cases/book-text.json`](cases/book-text.json) has two lists. `version` is the version of these rules, the one the fingerprint starts with.

`cases` go from blocks of text to sentences:

- `blocks`: the text of each block, divided into pieces. A piece with `silent` belongs to the Book and is not read aloud as it is written.
- `canonical`: the canonical text of all of it.
- `fingerprint`: the fingerprint of that text.
- `sentences`: every sentence in order, with `at`, its position, and `text`, what is shown, and what is read aloud except for its [formulas](formulas.md).

`pages` go from the pages of an EPUB to canonical text:

- `pages`: the content of each page, as text in `html`, to be saved as UTF-8, or byte by byte in `hex` when the encoding matters. One with `image` is an image listed as a page. One with `"linear": false` is outside the reading order.
- `spine`: the order of the pages, as indexes of `pages`. Without it, each page comes once, in the order given.
- `canonical` and `fingerprint`: as above.
