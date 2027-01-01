# Library

The Library is the set of Books on the phone, each with all or some of its chapters. It is what the reader opens to. Its look and layout are in [`DESIGN.md`](../../DESIGN.md) and `design/library.html`; this says what it does.

## The screen

- **The list.** Each Book with its cover, title, authors, how much was heard (or "Not started", or "Finished") and how many of its chapters are on the phone. The last Book read comes first, and those never read follow in the order they were imported. A title is cut at 3 lines here and shown whole on the Book's page. A Book without a cover shows the first letter of its title.
- **Editions.** Two Books with the same title and authors but different text are separate. While both are there, "Edition 1" and "Edition 2", in the order they were imported, tell them apart: under the authors, and in the dock of the list, where only the title shows.
- **Continue.** The dock holds the last Book read: it names the chapter and the minutes left, and opens it at the reading position with the voice playing. That is also so when the chapter is in the player, paused, and was skipped to another place since. With no Book read yet it says "Start", for the first Book of the list and its first chapter on the phone.
- **The next chapter is missing.** When everything up to a missing chapter was heard, the dock says "Next chapter not on this phone", names it and offers to import it. When the missing one is the chapter of the place, deleted before its end, it says "Your chapter is not on this phone" instead. It never plays the heard chapter again nor skips the missing one, even with later chapters on the phone, which open from their rows.
- **A finished Book** is one whose last chapter was heard to its end. It says "Finished" instead of its share, and the dock starts it again at its first chapter on the phone. It stays finished until that sounds.
- **A Book.** A row opens its chapters, in reading order. Sections that were left out are not listed. Each chapter says how long it is, whether it was heard, or that the voice is in it. Choosing a chapter opens it paused: at the reading position if the Book is in it, and otherwise at its start. The dock is about that Book.
- **Missing chapters** are listed with their title, say "Not on this phone", and import when touched. One that counts as heard says so too, whether it was deleted or never there.
- **Import.** "Import" in the top bar, a missing chapter, the dock when the next chapter is missing and, with an empty Library, the button in the dock open the system's file picker. Every file is offered.
- **While importing** a panel on the dock names the file and shows the share done, with "Cancel", which goes as soon as it is pressed. Stopping can take a moment; if the Book was all in by then, the panel says so. The Library can be used meanwhile, but a second import cannot be started, so everything that offers one goes away until it ends, and so does the way to delete; the words around it stay where they are. The Book appears only when it is all in. The import goes on when the screen is left, for as long as the system keeps the app.
- **Done:** the panel says which Book and how many chapters, with "Open", which shows its chapters, and "Close". For a Book already there it says that it was updated, and how many chapters were added and replaced. If the Book was started, also when it had been deleted, it says that the reading position is kept. For another Book with the title and authors of one already there, it says that its text is different, so it is a separate Book, and that the other has not changed.
- **Refused or failed:** the panel says why, and that the Library has not changed. A damaged file or one that is not a Book Package offers another file; a newer format asks to update awen; with no space it says how much is free, and how much is needed when the package alone is larger than that, and offers to try again. A package of a Book that is there, but whose saved details cannot be read, is refused too.
- **Interrupted.** When the system closed the app in the middle of an import, the next time the Library opens the panel says that the file was not imported and that the Library has not changed, and offers to choose it again. It never tries by itself, and says nothing if the Book was already all in. The notice goes with "Close", with Back or with a new import, and does not show over the player.
- **Deleting.** "Delete from this phone", at the end of a Book's page, turns the page into the choice of what to delete: each chapter on the phone with the space it takes, and in the dock all of them, with the space of the whole Book. Only one chapter goes at a time. "Done" ends the choice, and "Library" goes to the list at once. Starting it closes the panel of an import that ended.
- **The question.** Nothing is deleted without asking, in the panel on top of the dock, and there is no undo. It says how much space is freed and that it can be imported again; that the place is kept, for the chapter of the place and for a Book that was started; and that the voice will stop, only while the voice is speaking there. The last chapter on the phone is asked about as the whole Book. Of two Books with the same title and authors, the question about a whole one says its edition, and the page and its dock always do. While it is open the dock does not offer to delete. When it could not be deleted, the same panel says so and that it is still on the phone, and offers to try again.
- **After deleting** nothing is shown but the change. Deleting a Book leads to the list, or to the empty Library.
- **Back** closes the question, then ends the choice of what to delete, then closes the panel of a finished, refused or interrupted import, and then goes from a Book to the list.
- **Keyboard focus** goes to "Cancel" when an import starts and to what the panel says when it ends, unless the reader has moved it out of the panel. Closing the panel gives it back to what started the import.
- **The focus when deleting**, of a keyboard or a screen reader, goes to "Done" when the choice starts, and back to "Delete from this phone" when it ends. The question opens with it on "Keep", and closing it gives it back to what asked. After a deletion it goes to the next chapter that can be deleted, or the one before when there is none, or to the Book that took the place of the deleted one; with an empty Library, to the button that imports. What takes it is scrolled into sight, and a screen reader says what was deleted.
- **Look.** The Library wears the `ruled` Binding and the Palette of the last Book read, as the reader [chose it](settings.md#the-look-of-a-book), or `oxblood` with none read. The theme is the one in the settings, and the text size follows the phone. With the phone on its side there is no status bar, as in the reading screen. In the dark a cover is dimmed, a light one more: the factor is worked out when it is imported, and is 65% where it is not known.
- **Minutes left** are those the voice takes at the [speed](settings.md#what-can-be-chosen) that was chosen. The length of a chapter is always that of its audio, so a chapter that was started shows it beside the minutes left only at 1x.

[Saved Words](saved-words.md) are kept apart, and neither an import nor a deletion changes anything in them.

## Importing

The rules are in [`cases/library.json`](cases/library.json), which every reader runs as tests, along with [the shared sample](cases/sample.awen).

- A package with a fingerprint that is not in the Library adds a Book. One with a fingerprint that is there adds the chapters that are new and replaces the repeated ones. The title does not matter.
- The details and contents of the latest package win, except that a chapter on the phone is never lost. A package without a cover leaves the one there was.
- A package that is damaged, is not a Book Package, or is of a newer version is refused. So is one with a file that its index or a chapter names and it lacks, with a path that leaves the package, with sentences or words that are not in order or are outside their chapter or sentence, or with an index or a chapter's text of more than 16 MB once decompressed.
- What the reader keeps about each Book, and the reading positions, carry a version. When what it keeps about a Book cannot be read, or a newer reader wrote it, the Book is not listed, nothing of it is deleted, and its packages are refused. Reading positions that cannot be read count as none, and are set aside instead of written over.
- An import changes the Library in one step, at its end. One that fails, is cancelled, runs out of space or is stopped with the app leaves the Library as it was.
- A package is read once, from start to end, and is never held in memory whole. One that is larger than the free space is refused before it is read.

## Deleting

The rules are in the same cases.

- A chapter goes with every file that is only its own: its audio, its text and its images. The Book stays, with the chapter as missing.
- Deleting the last chapter on the phone deletes the Book. A Book goes with all its files.
- What a chapter takes, and what a Book does, is the size of those files.
- Nothing that was heard is forgotten. The reading position stays, with the share heard, and so does the [look](settings.md#the-look-of-a-book) of the Book. All of it is there when the Book is imported again.
- What is being deleted leaves the player first, paused or not: the last seconds heard are saved, the [sleep timer](playback.md#the-sleep-timer) that was running goes, and neither the app nor the system's playback controls go on with it. The notice that a timer ended goes when the chapter where it was set does. Any other audio plays on, and stops before a chapter that was deleted, as before any missing one.
- It is there or gone at any moment: when the app is closed halfway, the next start removes what is left. A chapter whose audio or text is not there counts as deleted, so one can be deleted also when there is no space left to write that it was.
- What cannot be deleted stays in the Library, although its voice has already stopped, and [the question](#the-screen) says so.
- Reading positions that could not be saved for lack of space are saved once something is deleted.

## Reading position

Each Book has one reading position: a chapter, the sentence reached and the time in its audio.

- It moves only when audio sounds. Deleting a chapter or a Book does not move it. Opening another chapter does not move it, and neither does skipping while paused, until it plays from there.
- When it cannot be saved, as with no space left, it is kept while the app is open and saved with the next one.
- The chapters before it count as heard, on the phone or not, as does the current one once it has played to its end.
- The share heard of a Book is that of its words: the chapters before the position, and the part of the current one in proportion to its time.
- When an import replaces the chapter it is in, the position stays on the same sentence, at its time in the new audio. A chapter that had ended stays heard, and the new audio does not start by itself.
- When the current chapter has ended, continuing goes to the next one, from its start. A missing chapter is never skipped over: when the next one is missing, the position stays where it is until that one is imported.
- When the chapter it is in was deleted, the Book waits for that one in the same way, and goes on at the same sentence once it is imported. A later package that does not list the chapter does not take it away. After the whole Book was deleted nothing is known of its chapters, so there a position in a chapter that the new package does not list counts as none.

In the cases, each chapter has two sentences, the second one starting `sentenceMs` into its audio (5000 unless a step says otherwise), and each `words` is 100. `contents` are the chapters a package lists, `chapters` those it has, and `damage` what is wrong with it. `reach` is the position reported by playing a chapter, and `finish` is the chapter playing to its end. `delete` deletes a `chapter`, or without one the Book, and its `question` is what is asked before: whether it is about the `whole` Book, and whether it says that the place is kept. After all the steps the app restarts, and `books` is what the Library then shows, in its order. Each of its `chapters` has what was heard of it, `heard`, `current` for the one of the place or `unheard`, and `missing` when it is not on the phone; an unheard one that is missing says only that. `continue` is where each goes on, with `missing` when that chapter is not on the phone. `twin` says that an import brought another Book with the title and authors of one already there, and `edition` is the number that tells them apart.
