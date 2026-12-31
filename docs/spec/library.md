# Library

The Library is the set of Books on the phone, each with all or some of its chapters. It is what the reader opens to. Its look and layout are in [`DESIGN.md`](../../DESIGN.md) and `design/library.html`; this says what it does.

## The screen

- **The list.** Each Book with its cover, title, authors, how much was heard (or "Not started") and how many of its chapters are on the phone. The last Book read comes first, and those never read follow in the order they were added. A title is cut at 3 lines here and shown whole on the Book's page. A Book without a cover shows the first letter of its title.
- **Continue.** The dock holds the last Book read: it names the chapter and the minutes left, and opens it at its place with the voice playing. With no Book read yet it says "Start", for the first Book of the list and its first chapter on the phone.
- **A Book.** A row opens its chapters, in reading order. Sections that were left out are not listed. Each chapter says how long it is, whether it was heard, or that the voice is in it. Choosing a chapter opens it paused: at the reading position if the Book is in it, and otherwise at its start. The dock continues that Book.
- **Missing chapters** are listed with their title, say "Not on this phone", and import when touched.
- **Import.** "Import" in the top bar, a missing chapter and, with an empty Library, the button in the dock open the system's file picker. Every file is offered, since `.awen` has no registered type.
- **While importing** a panel on the dock names the file and shows the share done, with "Cancel". The Library can be used meanwhile, and a second import cannot be started. The Book appears only when it is all in. The import goes on when the screen is left, for as long as the system keeps the app.
- **Done:** the panel says which Book and how many chapters, with "Open", which shows its chapters, and "Close". For a Book already there it says how many chapters were added and replaced, and that the reading position is kept.
- **Refused or failed:** the panel says why, and that the Library has not changed. A damaged file or one that is not a Book Package offers another file; a newer format asks to update awen; with no space it says how much is needed and how much is free, and offers to try again.
- **Back** closes the panel of a finished or refused import, then goes from a Book to the list.
- **Look.** The Library wears the `ruled` Binding and the Palette of the last Book read, or `oxblood` with none read. The theme follows the phone, and so does the text size.

A Book or a chapter cannot be removed yet.

## Importing

The rules are in [`cases/library.json`](cases/library.json), which every reader runs as tests, along with [the shared sample](cases/sample.awen).

- A package with a fingerprint that is not in the Library adds a Book. One with a fingerprint that is there adds the chapters that are new and replaces the repeated ones. The title does not matter.
- The details and contents of the latest package win, except that a chapter on the phone is never lost. A package without a cover leaves the one there was.
- A package that is damaged, is not a Book Package, or is of a newer version is refused. So is one with a file that its index or a chapter names and it lacks, or with a path that leaves the package.
- An import changes the Library in one step, at its end. One that fails, is cancelled, runs out of space or is stopped with the app leaves the Library as it was.
- A package is read once, from start to end, and is never held in memory whole. One that is larger than the free space is refused before it is read.

## Reading position

Each Book has one reading position: a chapter, the sentence reached and the time in its audio.

- It moves while a chapter plays, and when one is skipped through. A chapter that was only opened does not move it.
- The chapters before it count as heard, as does the current one once it has played to its end.
- The share heard of a Book is that of its words: the chapters before the position, and the part of the current one in proportion to its time.
- When an import replaces the chapter it is in, the position stays on the same sentence, at its time in the new audio.
- When the current chapter has ended, continuing goes to the next one, from its start. A missing chapter is never skipped over: when the next one is missing, the ended one starts over.

In the cases, each chapter has two sentences, the second one starting `sentenceMs` into its audio (5000 unless a step says otherwise), and each `words` is 100. `contents` are the chapters a package lists, `chapters` those it has, and `damage` what is wrong with it. `reach` is the position reported by playing a chapter, and `finish` is the chapter playing to its end. After all the steps the app restarts, and `books` is what the Library then shows. Those that were read come first and in order.
