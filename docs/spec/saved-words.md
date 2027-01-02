# Saved Words

A Saved Word is a word the reader kept to practice, with its meaning there, the sentence it came from and the audio of that sentence. It is saved from its card on the [reading screen](playback.md#the-reading-screen). Nothing lists or practices them yet.

The rules are in [`cases/saved-words.json`](cases/saved-words.json), which every reader runs as tests.

## Saving

- **Save** is on the card of a word that has a meaning, and keeps the word or the whole expression. Once it is kept, the control fills in and reads "Saved". Another tap takes it back.
- A word with no meaning of its own, or not translated, cannot be saved.
- Saving neither closes the card nor moves the voice. Saved Words are not marked in the text.
- "Saved" shows only when the word is on disk, and "Save" only when it is not there any more. Taps made meanwhile are followed in order.
- When it cannot be done, as with no space left or with audio that cannot be cut, the control stays as it was and the card says so in one line, until the next tap or until the card closes. If the card closed before it was known, it says so when that word is looked up again.
- For a screen reader the control is a toggle, named with the word, that is "Saved" or "Not saved".

## Which word it is

A Saved Word is known by the [fingerprint](book-text.md#fingerprint) of its Book, the [position](book-text.md#positions) of its sentence, and where each of its words starts and ends in that sentence. So the same word in another sentence is another one, and the card of one that is already saved opens as "Saved", also after the chapter is imported again. If a later package divides the words in another way, its card says "Save", and the one that was saved stays.

## What is kept

Each is a copy. Importing the chapter again, or losing it, changes nothing in it.

- The word or expression as the card shows it, its translation and its pronunciation.
- The text of its sentence, with which of its characters are raised or lowered, and its translation, if it has one. Images and formulas inside the sentence are not kept.
- Where each of its words is in the sentence and, when it is known, when it is said in the audio kept.
- The Book's fingerprint, title and authors, the chapter's title, both languages, and when it was saved.
- The audio of the sentence, in a file of its own: Ogg Opus, like that of the chapters. It is cut without decoding it, and starts to be heard up to 100 ms before the sentence and ends up to 100 ms after it, but never inside the sentences beside it. When [formulas](formulas.md) are read aloud with that sentence, they are part of it, also in the audio kept.

If an import replaces the sentence while its card is open, that card saves nothing.

Saved Words are kept apart from the Library, and nothing done to the Library deletes them. Uninstalling the reader does.

- The list carries a version. One that cannot be read, or that a newer reader wrote, counts as empty. It is set aside instead of written over, and its audio stays: from then on, only taking a word back deletes audio.
- The audio is written before the list names it, and deleted after the list forgets it. So a reader that is stopped at any point has the whole word or nothing of it, and audio that no word has is deleted at the next start, unless a list was ever set aside.

## The cases

`clip` has sentences as their start and end in the chapter's audio, and `expect` is the piece that is kept of the one at index `sentence`, all in milliseconds.

In `saved`, the steps are:

| `do` | Meaning |
| --- | --- |
| `import` | A package of the Book `book`, `a` unless it says otherwise, with one chapter that has the sentences of `packages` under that name. Its audio lasts 4 seconds. |
| `tap` | A tap on Save in the card of the word at index `word` of the sentence at `at`. Nothing happens when it cannot be saved. |
| `restart` | The app stops and starts again. |

After them `words` are the Saved Words, in the order they were saved, and `cards` what the control of a word says, with `null` when there is none. Both are the same after another restart.
