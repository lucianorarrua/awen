# Settings

What the reader chooses about the voice and the page. All of it is remembered. Its look and layout are in [`DESIGN.md`](../../DESIGN.md) and `design/reader.html`; this says what it does. The sleep timer, which is not remembered, is in [playback.md](playback.md#the-sleep-timer).

The rules are in [`cases/settings.json`](cases/settings.json), which every reader runs as tests.

## What can be chosen

| Setting | Offers | Before choosing | For | Where |
| --- | --- | --- | --- | --- |
| Speed | 0.5x, 0.75x, 1x, 1.25x, 1.5x | 1x | every Book | the dock of the reading screen |
| Text size | 18 to 36, in steps of 2 | 18 | every Book | the settings |
| Theme | the phone's, light, dark | the phone's | every Book | the settings |
| Binding | woven, ruled | what the Book suggests | one Book | the settings |
| Palette | heather, oxblood | that of its Binding | one Book | the settings |

- **Speed** changes how fast the voice speaks and not its pitch. Whoever asks for a speed out of the offered range, also from outside the app, gets the nearest one in it. [Hear](playback.md#the-reading-screen), on the card of a word, goes at that speed too. The minutes left, on the reading screen and in the Library, are those the voice takes at that speed. The length of a chapter is that of its audio.
- **Text size** is that of the reading text, and the phone's font scale multiplies it, up to the size where both stop. There the settings say that the words are already as large as they get.
- **Theme** is that of the whole app.

## The look of a Book

- A Book wears the Binding that it suggests, `woven` or `ruled`, and `ruled` when it suggests none or one the reader does not know. `woven` brings the Palette `heather`, and `ruled` brings `oxblood`.
- What the reader chooses wins over that. Any Palette goes with any Binding.
- Choosing what the Book would have anyway stores nothing, so that a later suggestion can still arrive. For the same reason, choosing a Binding drops the Palette chosen before when it is the one that Binding brings.
- "Book's own look" drops both choices. It is there only while the look differs.
- The look is kept by the [fingerprint](book-text.md#fingerprint) of the Book and apart from its chapters, so importing it again does not change it.

## The settings on the reading screen

- The control on the right of the top bar opens them over the page, in place of the top bar and the dock. Opening them closes the card of a word, and the voice goes on if it was speaking before. An open translation stays open, and the voice still waits for it.
- Each choice changes the page at once. Meanwhile one sentence stays where it is: the one being spoken if any of it is in sight, or else the first in sight.
- The page follows the voice over them when the spoken sentence was in sight as they opened, even if a scroll had stopped the following. If it was not, the page stays where it is until the voice comes to a sentence that is in sight. Scrolling the page goes from one to the other, by whether the spoken sentence is left in sight, and does not close them.
- "Done", Back, or a touch on the page closes them. That touch does nothing else.
- They stay open when the phone is turned.
- **The focus** of a keyboard or a screen reader goes into them as they open. With a keyboard, Tab goes round their controls, and never to their title or the page. Closing them takes it back to the control that opened them, or to pause when the top bar does not come back. With a keyboard, left and right move the text size. For a screen reader, each option says what it is of, as in "Theme, Dark", and the controls for larger and smaller text say the size.

## What is kept

Settings that cannot be read count as not chosen, and a name that the reader does not know counts as the one before choosing.

The cases start with nothing chosen and take their `steps` in order. The package of the Book suggests the Binding `suggests`, when there is one. At the end `own` tells whether the Book has the look it would have with nothing chosen. The steps are:

| `do` | Meaning |
| --- | --- |
| `speed`, `textSize`, `theme` | The reader chooses it for every Book. |
| `binding`, `palette` | The reader chooses it for this Book, or for another with `book`. |
| `own` | The reader goes back to the Book's own look. |
| `suggest` | A later package of the Book suggests another Binding. |
| `restart` | The app stops and starts again, keeping only what it saved. |
| `damage` | What the app saved becomes unreadable. |
