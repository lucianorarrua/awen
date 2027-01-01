# A Book Package is a ZIP with our own layout

The pipeline hands a book to the reader as `.awen` files: an ordinary ZIP holding a versioned JSON index, text, translations, cover, images and one audio file per chapter. Every package carries the whole book's details and table of contents, plus one or more chapters. A complete book is just the package that has them all, so there is one format and one way to import it. Importing adds the book if it is new, adds missing chapters, and replaces those already there.

## Considered Options

- **EPUB 3 with Media Overlays.** The existing standard for text synchronized with audio, but it has no place for translations of a word at a given point in the text, so the part that matters most would be an extension other readers ignore.
- **Separate formats for books and chapters.** Two import paths that do nearly the same thing.
- **Identify a book by title, ISBN or a hash of the EPUB file.** Titles repeat across editions, ISBNs can be missing or survive a corrected text, and the same book downloaded from two places can differ byte by byte.

## Consequences

- A book is identified by a fingerprint of the EPUB's text, so repackaged copies with the same text are one book, and an edition with different text is another. The fingerprint is taken before any choice about what to narrate, and its rules cannot change without orphaning books already on the phone.
- Sentences are identified by their place in the text, not by their time in the audio. Regenerating with another narrator replaces audio and translations and keeps progress and Saved Words.
- The reader checks the version and refuses a package it does not understand.
