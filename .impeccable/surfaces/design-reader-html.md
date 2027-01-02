---
version: 1
slug: "design-reader-html"
primary_target: "design/reader.html"
related_targets: ["design/index.html"]
---

# Reading screen

- **Scope:** one Book chapter being read and heard, on a phone. It includes the card of a word, the settings, and the images and tables of the chapter. The Library is in `design-library-html.md`.
- **Mode:** Read. The text leads; the playback controls follow Operate rules.
- **Audience and job:** someone in bed, in the dark, with the phone in the right hand, following the text with their eyes while it is spoken. They pause little, and looking something up is a short interruption.
- **Success:** a whole chapter without losing the line, and pausing or repeating without looking for a control.
- **Always at hand:** pause and repeat with one tap, sleep timer and speed with two. Each sentence has play on its left and translate on its right, and the whole margin answers, not only the icon.
- **Must not:** fill the page with competing buttons, move the text abruptly, look like a study tool, feel cold, look AI-generated or like stock Material 3.
- **Medium:** HTML and CSS as the visual reference for a Compose app. 1px is 1dp and 1rem is 16sp.

## Behavior

- **Following.** The text rests while the spoken sentence is comfortably in view and glides (700 ms) only when it is not, starting 750 ms before the next sentence, so that the page is still when the block turns. With animations removed on the phone it does not start early: it jumps when the next sentence starts. A sentence that does not fit is followed line by line, from the time of each word. Scrolling by hand stops the following until "Back to the voice", until the reader plays or repeats, or until following would not move the page.
- **Repeat** always speaks. It goes back to the start of the sentence and its label becomes "Previous" for 2 seconds; a tap in that window goes to the sentence before the repeated one.
- **Controls of the sentences.** While the voice leads, only the spoken sentence shows its icons, and the others stay out of sight. Their margins keep answering, and a touch shows the icon for a moment. They come back when the voice pauses or the page is scrolled away from it. `?controls=always` leaves them in view.
- **Play in a sentence** moves the voice there. After a jump of more than one sentence, "Back to where you were" stays for 10 seconds, and a second jump in that time keeps the first place. Its time does not run while the choices of Speed or Sleep, or the card of a word, cover it. The sentence being spoken shows the repeat sign instead.
- **Speed** opens its choices on top of the dock: 0.5x, 0.75x, 1x, 1.25x and 1.5x. Choosing one applies it and closes them; so do a second tap on the control and scrolling, without changing anything. The voice goes on meanwhile.
- **Sleep** opens its choices the same way, under a line that says what it does: 10, 20, 30 or 45 minutes, off, or the end of the chapter. The control then shows the minutes left, also for the end of the chapter. The voice fades out when it ends (the prototype has no sound), and a notice says so until something is played and leads back to the sentence where it was set. Continue in the Library starts the voice at once, so it keeps the notice until the next time something is played, there or from the lock screen: in the morning that is the usual way in, and the notice would never be seen. Closing what was looked up, which lets the voice go on by itself, keeps it too. Once the voice plays and the page is scrolled away from it, "Back to the voice" takes its place until the page is back.
- **Translate** pauses and opens under its sentence, one at a time, with its icon boxed. It opens and closes by its height (250 ms) while the touched sentence stays where it is. It never scrolls past its own first line. Closing it resumes only if the voice was speaking. A sentence without a translation has no control.
- **Words.** Touching a word pauses and opens its card on top of the dock: the word, or the whole expression it belongs to, its pronunciation, its meaning in that sentence, and controls to hear it and to save it. The word is marked in the text and the card never covers it. A touch up to 20dp beside a word counts for it. Touching another word changes the card; touching the same word, anywhere else in the text, or Back closes it, and the voice goes on only if it was speaking. So does a margin whose icon is out of sight, without jumping or translating. Play closes it and speaks. The card stays while the page is scrolled.
- **Words with less to say.** One with no meaning of its own, such as an article, says so and offers to translate the sentence instead of saving. In a sentence whose words were not translated, it says that the word is not translated and offers the sentence in the same way, if it has a translation; the prototype does not have this state. Without the times of its words there is no control to hear. A word with nothing to offer does not respond.
- **Saving** keeps the word with its sentence for later practice; a second tap takes it back. Saved words are not marked in the text.
- **Settings.** The control on the right of the top bar raises a panel over the page. The page above it is the one being read, and every choice changes it at once while one sentence keeps its place: the spoken one if any of it is in sight, or else the first in sight. If the spoken sentence was in sight and the panel would cover it, the page moves it up as the panel opens. Scrolling the page above keeps the panel open.
- **What the settings hold.** For all Books: the text size, 18 to 36, and the theme, the phone's, light or dark. For this Book only: the Binding and the Palette. Speed and Sleep stay in the dock.
- **The Book's look.** A Binding brings its own Palette until the reader chooses another one. Choosing what the Book would have anyway stores no choice, so a later suggestion can still arrive. For the same reason, choosing a Binding drops the Palette chosen before when it is the one that Binding brings. "Book's own look" drops both choices; it is there only while the look differs.
- **The voice and the settings.** Opening the panel does not stop the voice. What the page does depends on whether the spoken sentence was in sight when the control was touched: whole between the top bar and the dock or, when it is too long for the comfortable zone, the line being spoken.
  - *In sight:* the page follows the voice above the panel, even if a scroll had stopped the following. A sentence rests between 16dp under the status bar and 16dp above the panel; the top bar, which is hidden, does not count. When the next one would not, its top glides to 16dp under the status bar. One that does not fit there is followed line by line. A choice that changes the size of the text, or turning the phone, brings the spoken words back there.
  - *Scrolled away:* the page stays where it is, also when the phone is turned, until the voice reaches a sentence that already rests there.
  - Scrolling the page with the panel open goes from one to the other, by whether the spoken sentence is left in sight above the panel.
  - A voice that was paused stays paused: if its sentence was in sight, turning the phone or a new size brings it back above the panel, whole when it fits and else from the line being spoken.
  - The panel covers pause, which is one touch on the page away.
- **Closing the settings:** "Done", a touch on the page above (which does nothing else), or Back. If the page was following the voice it goes on, so the top bar does not come back. In a pause the top bar comes back, and a sentence that was in sight comes down clear of it.
- **Images, tables and formulas** go between the sentences, or inside them, where the Book has them. The voice passes them by, and the page follows the sentences: only a formula right after the spoken one has to be in view with it. They have no controls and no frame.
- **Enlarging.** A touch on an image opens it over the screen and pauses. Two fingers zoom it, one moves it, and a double tap goes from whole to three times and back, so that one hand is enough. "Close" is where play was, and Back closes it first. With a card or choices open, a touch on an image only closes those. Inside a sentence, a touch counts for the nearer of a word and an image.
- **Wide tables** move sideways on their own, without stopping the following. A line under them shows which part is in sight.
- **Keyboard.** While the panel is open, Tab goes round its controls and never to the page behind. Closing it leaves the focus on the settings control, or on pause when the top bar does not come back.
- **Small and large.** The panel's type stops growing where the dock's does, and it never takes more than 62% of the height, so the page stays in sight at any font scale; what does not fit scrolls inside. On its side the panel stands on the right and the page reflows into the width left.
- **Library and back.** The control on the left of the top bar and Back lead to the Library, which then offers to continue this Book. At a missing chapter, the link leads to the Book's chapters, where it can be imported.
- **Top bar.** The way to the Library, the title, the share heard, the minutes left and the settings appear only while the voice is not leading: paused, or scrolled away. Looking something up while the voice leads does not bring it, because it could fall on what was touched.
- **System bars.** The status bar hides while the voice leads and comes back with the top bar, so no clock sits over the moving text. On its side it stays hidden: it would lie over the page and the dock at once, and no color of its icons can be seen on both. The page, the top bar and the dock keep clear of the camera and the navigation bar. `?bars` draws them.
- **Back** closes an enlarged image, then the settings, then the choices, then the card of a word, then an open translation, and only then leaves the Book.
- **Chapters** follow one another, and a new one comes in with its title. At a missing one the voice stops and the page says which it is.
- One notice at a time, on top of the dock, never over the text's controls.

## States and ranges

Playing, paused, scrolled away, after a jump, translation open, card of a word, of an expression and of a word with no meaning, word saved, no word times, speed and sleep choices open, settings open with the Book's look and with another, a figure, a formula between paragraphs and inside a sentence, a wide table, an image enlarged and zoomed, an image that cannot be opened, the text already as large as it gets, timer on and ended, another speed, next chapter, missing chapter. Sentences from one word to longer than the screen, chapters up to 500 sentences, text from 18sp to 36sp and the phone's font scale up to 200%, from 26dp of text up the controls go under their sentence, phones from 360dp wide and on their side, light and dark, both Bindings with either Palette.

## In the prototype

`reader.html?state=settings` opens the settings, with `book`, `at`, `theme`, `read`, `binding`, `palette`, `scale` and `bars` as elsewhere. A choice is written into the address and nowhere else: a Binding or Palette is not kept per Book once the page is left.

The science book (`book=candle`) has a figure, a table, a formula between paragraphs and one inside a sentence, all drawn for this prototype, and `state=image` opens the first one. An image that cannot be opened and photographs are not there.

## Direction contract

**THESIS:** One reader, bound differently for each Book. The voice turns the page over sentence by sentence, instead of a marker moving over grey text or a waveform standing in for the book.

**OWN-WORLD:** Two Welsh ways of holding a pattern. Woven: a double-weave blanket whose reverse shows where the voice is, bottle green over plum, edges in stepped diamonds. Ruled: a sol-fa hymn sheet, oxblood and duck-egg green, where the spoken sentence is a bar closed by a double barline. Besley, a Clarendon, sets everything but the phonetic signs. Words stay between two rules, controls outside them.

**STORY:** The reader sees at a glance which sentence is spoken and how much of the chapter has gone by, follows without touching anything, and trusts that nothing is lost when they stop.

**FIRST VIEWPORT:** The chapter title over the first sentences, the spoken one turned over. At the bottom, inside the thumb's reach, the chapter line above four controls, pause the largest and furthest right.

**FORM:** A mix the user chose after seeing three directions: the assigned one (sixth on the list, the sol-fa hymn sheet) for the layout, and the pick (first, the double-weave blanket) for the turning block and the chapter line. seed:00dfeb0a5c18db44

**FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
