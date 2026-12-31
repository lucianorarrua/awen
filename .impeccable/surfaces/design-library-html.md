---
version: 1
slug: "design-library-html"
primary_target: "design/library.html"
related_targets: ["design/reader.html", "design/index.html"]
---

# Library

- **Scope:** the Books on the phone, the chapters of each, and importing a Book Package. The settings are not part of it.
- **Mode:** Operate.
- **Audience and job:** someone in bed with the phone in the right hand who wants to go on reading, and now and then adds a Book or a chapter.
- **Success:** going on with the last Book takes one tap under the thumb.
- **Medium:** HTML and CSS as the visual reference for a Compose app. 1px is 1dp and 1rem is 16sp.

## Behavior

- **The list.** Each Book with its cover, title, author, progress and how many of its chapters are on the phone. The last Book read comes first, and a newly imported one that was never read goes after the Books that were. Long titles are cut at 3 lines here and shown whole on the Book's page.
- **Continue.** The dock holds the last Book read. It opens the reading screen at its place and the voice starts.
- **A Book.** A row opens its chapters, in reading order. Sections that were left out are not listed. Each chapter says how long it is, whether it was heard, or that the voice is in it. Choosing a chapter opens the reading screen paused: at the saved place for the current one, at its start for another. Its dock continues that Book, or starts it at its first chapter on the phone.
- **Missing chapters** are listed with their title, say "Not on this phone", and import when touched.
- **Import.** "Import" in the top bar, a missing chapter and, with an empty Library, the button in the dock open the system's file picker.
- **While importing** a panel on the dock names the file and shows the share done, with "Cancel". The Library can be used meanwhile; a second import cannot be started, so everything that offers one goes away until it ends: "Import" in the top bar and in the missing chapters, and the button of an empty Library. The Book appears only when it is all in.
- **Done:** the panel says which Book and how many chapters, with "Open" and "Close". For a Book already there it says that it was updated, how many chapters were added and how many replaced, and that the reading position is kept. "Open" leads to the chapters of that Book.
- **Refused or failed:** the panel says why, and that the Library has not changed. A damaged file or one that is not a Book Package offers another file; a newer format asks to update awen; with no space it says how much is needed and how much is free, and offers to try again.
- **Back** closes the panel of a finished or refused import, then goes from a Book to the list. An import goes on when the screen is left.
- **Look.** The Library wears `ruled` and the Palette of the last Book read, the reader's choice included, so that coming back from it does not change the color. With no Book read yet it wears `oxblood`. The theme follows the reader's setting.
- **Text size.** Only the phone's font scale applies, not the reading text's size.

## States and ranges

Some Books, none, importing, imported, chapters added to a Book, damaged file, newer format, no space. A Book not started, one with chapters missing, one without a cover, one with a white cover, one with a very long title. Phone font scale up to 200%, phones from 360dp wide and on their side, light and dark.

## In the prototype

`library.html`, with `?book=willows`, `candle`, `gulliver`, `glass` or `frankenstein`, `?last=` for the Book read last, and `?state=empty`, `importing`, `imported`, `added`, `damaged`, `newer` or `nospace`. `theme`, `scale`, `bars`, `binding` and `palette` work as in the reading screen. There is no file picker: "Import" plays an import of Frankenstein, which is in the list only after it, or with `?new=also`, or alone with `?new=only`. Covers, durations and progress are made up, and only two chapters have text. Opening another page ends the import that is playing, and a Binding or Palette chosen in the address is not kept per Book. The reading screen always starts its chapter at 0%, on a shorter text, so its minutes left are not those that the Library says. `bars` keeps the room of the system bars here but does not draw them. Escape stands for Back.

## Open decisions

- How a Book is removed from the phone.
- How the reading position in another chapter is kept when the reader chooses one.
