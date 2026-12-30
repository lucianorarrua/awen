# The text of a Book

Which text a Book has, how it is identified, and how it is divided into sentences. The pipeline and every reader have to agree on this. [`cases/book-text.json`](cases/book-text.json) has shared test cases.

## What counts as text

The text is every piece of text inside the `body` of the EPUB's pages, in the order of its spine, including pages outside the reading order (`linear="no"`). A page listed twice counts once, where it is first listed. A page with no `body` counts whole, and an image listed as a page has no text.

These are left out, with everything inside them: `head`, `script`, `style`, `template`, `svg`, `audio`, `video`, `object`, `iframe`, `nav`, `rt`, `rp`, `annotation`, `annotation-xml`. So are attributes, such as the `alt` of an image.

Pages are read as HTML, whatever they declare, so unclosed tags and named entities such as `&nbsp;` work. Four things differ from what a browser does with HTML:

- a tag that closes itself, such as `<title/>` or `<a id="x"/>`, is closed, whichever element it is
- the inside of a CDATA section is text
- prefixes of element names are ignored, so `m:math` is `math`
- anything after `</body>` is left out

The encoding of a page is the first of these that can decode all of it: the byte order mark, the XML declaration, UTF-8, the `<meta>` charset, Windows-1252. Without a byte order mark, a declaration of UTF-16 is ignored, because it could not have been read.

Some text is **silent**: it belongs to the Book, and counts for everything below, but is never read aloud. That is:

- footnotes, and the marks that call them
- tables, except those that only place text on the page
- captions of figures
- formulas written as text (`math`)
- page numbers of the printed edition

## Canonical text

1. Join all the text, silent text included, with nothing in between.
2. Remove these characters: U+0009 to U+000D, U+0020, U+0085, U+00A0, U+00AD, U+1680, U+2000 to U+200B, U+200E, U+200F, U+2028, U+2029, U+202F, U+205F, U+2060, U+3000, U+FE0E, U+FE0F, U+FEFF.
3. Normalize the result to Unicode NFC.

Case, quotation marks and dashes are kept as they are.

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
- the full stop belongs to an abbreviation (Mr., Dr., St., e.g.), to initials (J. R., U.S.), or to a number (No. 5)
- the text before it is only a number, or a word like "Chapter" and a number: "2. The bank"
- the text before it has no letters or digits

A block with no letters or digits, such as `* * *`, has no sentences.

Known mistakes: “Stop!” Mr. Darcy said. is two sentences, and so is "Well . . . I suppose so." A sentence that ends in an abbreviation or an initial is joined to the next. Languages that do not put a space after a sentence, such as Chinese and Japanese, are not supported yet: their sentences come out too long and their word counts too low.
