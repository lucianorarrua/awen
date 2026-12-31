---
version: 1
slug: "design-library-html"
primary_target: "design/library.html"
related_targets: ["design/reader.html", "design/index.html"]
---

# Library

- **Scope:** the Books on the phone, the chapters of each, importing a Book Package, and deleting. The settings are not part of it.
- **Mode:** Operate.
- **Audience and job:** someone in bed with the phone in the right hand who wants to go on reading, and now and then adds a Book or a chapter.
- **Success:** going on with the last Book takes one tap under the thumb.
- **Medium:** HTML and CSS as the visual reference for a Compose app. 1px is 1dp and 1rem is 16sp.

## Behavior

- **The list.** Each Book with its cover, title, author, progress and how many of its chapters are on the phone. The last Book read comes first, and those never read go after the Books that were, in the order they were imported. Two Books with the same title and authors but different text are separate, each with its own place; "Edition 1" and "Edition 2", in the order they were imported, tell them apart while both are there. Long titles are cut at 3 lines here and shown whole on the Book's page.
- **Continue.** The dock holds the last Book read. It opens the reading screen at its place and the voice starts. When its chapter was heard to the end, it goes on at the start of the next one.
- **The next chapter is missing.** When everything up to a missing chapter was heard, or the chapter of the place was deleted, the dock names the missing one and offers to import it, and the whole dock opens the file picker. It never plays the heard chapter again nor skips the missing one, even with later chapters on the phone, which open from their rows. The place stays where it is; once the chapter is imported the dock continues, at its start, or at the same sentence if it was the chapter of the place.
- **A finished Book** is one whose last chapter was played to its end. It says "Finished" instead of its share, with no congratulation, and the dock starts it again at its first chapter on the phone. The place moves only once that sounds, and then "Finished" goes.
- **Reading position.** Each Book has one. It moves only when audio sounds: opening another chapter does not move it, and playing it does.
- **A Book.** A row opens its chapters, in reading order. Sections that were left out are not listed. Each chapter says how long it is, whether it was heard, or that the voice is in it. Choosing a chapter opens the reading screen paused: at the saved place for the current one, at its start for another. Its dock continues that Book, or starts it at its first chapter on the phone.
- **Missing chapters** are listed with their title, say "Not on this phone", and import when touched.
- **Import.** "Import" in the top bar, a missing chapter and, with an empty Library, the button in the dock open the system's file picker.
- **While importing** a panel on the dock names the file and shows the share done, with "Cancel". The Library can be used meanwhile; a second import cannot be started, so everything that offers one goes away until it ends: "Import" in the top bar and in the missing chapters, and the button of an empty Library. The Book appears only when it is all in.
- **Done:** the panel says which Book and how many chapters, with "Open" and "Close". For a Book already there it says that it was updated, how many chapters were added and how many replaced, and that the reading position is kept. For another Book with the title and authors of one already there, it says that its text is different, so it is a separate Book, and that the other has not changed; it never offers to join them. "Open" leads to the chapters of that Book.
- **Refused or failed:** the panel says why, and that the Library has not changed. A damaged file or one that is not a Book Package offers another file; a newer format asks to update awen; with no space it says how much is needed and how much is free, and offers to try again.
- **Interrupted.** When the system closed the app in the middle of an import, the next time the Library opens the panel says that the file was not imported and that the Library has not changed, and offers to choose the file again; it never tries by itself. It may say so only if the import really did not land: if the app was closed just after it was all in, there is no notice. It goes with "Close", with Back or with a new import. It never shows over the reading screen, and "Cancel" does not leave it. If the app was still alive, the usual panel shows the progress or the result.
- **Deleting.** "Delete from this phone", at the end of a Book's page, turns the page into the choice of what to delete: one chapter at a time, or all of them from the dock. Each says how much space it takes. It is always confirmed on top of the dock, and the question says what it frees, that it can be imported again, that the place is kept when it is the chapter of the place or the whole Book, and that the voice will stop when it is playing there. "Keep" has the focus. There is no undo.
- **After deleting** nothing is shown but the change; a screen reader hears it. The focus goes to the next chapter that can be deleted, or to the Book that took the place of the deleted one. Deleting the last chapter on the phone deletes the Book, and is asked as such. Deleting a Book leads to the list, or to the empty Library.
- **The place is never lost by deleting.** Deleting a chapter does not move it, and the place of a deleted Book is kept for when it is imported again.
- **Back** closes the panel of a finished, refused or interrupted import, or the question before deleting, then ends the choice of what to delete, then goes from a Book to the list. "Library" in the top bar goes to the list at once. An import goes on when the screen is left, for as long as the system keeps the app.
- **Look.** The Library wears `ruled` and the Palette of the last Book read, the reader's choice included, so that coming back from it does not change the color. With no Book read yet it wears `oxblood`. The theme follows the reader's setting.
- **Text size.** Only the phone's font scale applies, not the reading text's size.

## States and ranges

Some Books, none, importing, imported, chapters added to a Book, another Book with the same title, damaged file, newer format, no space, interrupted, choosing what to delete, confirming it. A Book not started, one waiting for its next chapter, one finished, one with chapters missing, one without a cover, one with a white cover, one with a very long title. Phone font scale up to 200%, phones from 360dp wide and on their side, light and dark.

## In the prototype

`library.html`, with `?book=willows`, `candle`, `gulliver`, `glass`, `frankenstein`, `alice` or `alice2`, `?last=` for the Book read last, and `?state=empty`, `importing`, `imported`, `added`, `twin`, `damaged`, `newer`, `nospace`, `interrupted` or `interrupted-empty`. `?state=waiting` and `finished` show the last Book, or the one in `?book=`; `?state=delete`, `delete-chapter` and `delete-book` need `?book=`. `?playing` makes the voice sound in the last Book, which only changes the question before deleting. `theme`, `scale`, `bars`, `binding` and `palette` work as in the reading screen. There is no file picker: "Import" in the top bar plays an import of Frankenstein, which is in the list only after it, or with `?new=also`, or alone with `?new=only`; a missing chapter and the dock that waits for one play the import of that chapter. `?new=twin` has the two Alices. Chapters imported or deleted are forgotten when another page opens; deleted Books stay out through `?gone=`, and importing one of them again is not shown. Covers, durations, sizes and progress are made up, and only two chapters have text. Opening another page ends the import that is playing, and a Binding or Palette chosen in the address is not kept per Book. The reading screen always starts its chapter at 0%, on a shorter text, so its minutes left are not those that the Library says. `bars` keeps the room of the system bars here but does not draw them. Escape stands for Back.
