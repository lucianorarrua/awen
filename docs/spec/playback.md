# Playback

The reader plays one chapter of the [Library](library.md) at a time, and the reading screen shows its text. Its look and layout are in [`DESIGN.md`](../../DESIGN.md) and `design/reader.html`; this says what it does.

The rules that decide which sentence is spoken, where the voice is inside it, when it reads the formulas beside it, what Repeat does, when the way back is offered, what a word offers and what follows a chapter are in [`cases/reading.json`](cases/reading.json). Every reader runs them as tests. Sentences are counted from 0, and times are in milliseconds.

| Cases | Meaning |
| --- | --- |
| `spoken` | Which of the sentences that start at `starts` is being spoken at `ms`. |
| `characters` | How far into a sentence, in code points, the voice is at `ms`: where the word being said starts, or without word times the same share of the text as of its time. |
| `saying` | What the voice says at `ms` in a sentence with these `words`: its `words`, or the formulas between paragraphs that are read `before` or `after` them. |
| `repeat` | Where each tap on Repeat goes, with `spoken` the sentence being spoken then. |
| `wayBack` | After the `jumps`, the sentence the way back leads to at `atMs`, or `null`. Something is over it during each of `covered`. |
| `lookup` | What a touch on the word at index `word` offers, or `null` when it does not respond. Its `parts` are in code points, from the first character to what follows the last. `says` is its meaning, `NO MEANING` or `NOT TRANSLATED`. `hear` is the piece of the chapter's audio where it is said, and `sentence` tells whether the translation of the sentence is offered. |
| `inside` | `shown` is the sentence as it is laid out, with its images and formulas in their place: `◊` stands for an image and `·` for a thin gap. `piece` is a part of `text` in code points, from its first character to what follows the last, and `expect` the same part in `shown`. |
| `after` | What follows the chapter that starts at `start`, where `contents` lists the chapters and `chapters` those on the phone. |

## The reading screen

- **The page.** The chapter's title and the Book's, then every sentence in a block of its own, with more room between paragraphs. The images, tables and formulas of the package are [where the Book has them](#images-tables-and-formulas). It opens with the reading position in sight, paused or playing as it was asked.
- **The spoken sentence** is turned over to the other color, whole. With animations removed on the phone, nothing sweeps or glides.
- **Following.** The text rests while the spoken sentence is comfortably in view and glides only when it is not, over 700 ms, starting 750 ms before the next sentence, even when that one opens the next chapter. While paused, or with animations removed on the phone, it does not start early: with animations removed the page jumps when the next sentence starts. A sentence too far away to glide to, as after a long jump, comes in with a short fade instead. A sentence that does not fit is followed line by line. Scrolling by hand, by any means the phone offers, stops the following until "Back to the voice", until the reader plays or repeats, or until following would not move the page. The phone does not turn its screen off while the voice speaks and the reading screen is open.
- **Play in a sentence** is the whole margin on its left, out to the edge of the screen; with large text it is the left half of a row under the sentence. It plays from the start of that sentence, and the sentence being spoken shows the repeat sign instead. After a jump of more than one sentence, "Back to where you were" stays for 10 seconds, and a second jump in that time keeps the first place. Its time does not run while the card of a word, the choices of Speed or Sleep, or the settings cover it.
- **Controls of the sentences.** While the voice leads, only the spoken sentence shows its icons. The others come back on pause, or when the page is scrolled away, but not for what is looked up. Their margins always answer.
- **Translate** is the whole margin on the right of a sentence that has a translation, or with large text the right half of the row under it. It opens the translation under its sentence, one at a time, and boxes its icon. The sentence that was touched stays where it is, and then the page moves up if the translation does not fit, never past its first line. Another touch closes it. Without a translation there is no icon, and a touch there is one on the page.
- **Words.** Touching a word, or close beside it, opens its card on top of the dock: the word, or the whole expression it belongs to, with "…" between parts that are not together; its pronunciation, when there is one; and its meaning in that sentence. All its parts are marked in the text and no letter moves. If the card would cover them the page moves up, and when not all of an expression fits, the word that was touched does. Touching another word changes the card. Touching the same one, anything else on the page, even close beside a word, or Back closes it. Only the margin of the open translation leaves it: that one closes the translation.
- **Words with less to say.** A word that is in no translation, in a sentence whose words were translated, has no meaning of its own here, and the card says so. In one whose words were not, it says that it is not translated. Both offer the translation of the sentence, if it has one, which takes the place of the card. A word with nothing to offer does not respond.
- **Hear** is on the card when it is known where every word it shows is said. It plays that piece of the chapter's audio, from the first word to the end of the last, so an expression with its parts apart is heard with what is between them. It moves neither the voice nor the reading position, and the lock screen does not show it.
- **Save** is on the card of a word that has a meaning. What it does is in [saved-words.md](saved-words.md). The card stays open and the voice keeps waiting.
- **The voice and what is looked up.** The voice pauses when a card or a translation opens, and goes on when the last of them closes only if it was speaking. Starting the voice, from the reading screen or from outside, closes both. So does coming back to the screen after the voice moved on, although it stopped again. Leaving the screen closes both too, and the voice goes on if it was speaking. While the voice only waits, the top bar and the status bar stay away, as if it were speaking.
- **With a card open**, a margin whose icon is out of sight only closes it.
- **Turning the phone** leaves open what was open. An import that replaces the text of the chapter closes it.
- **The dock** shows how much of the chapter was heard, and has Speed, Sleep, Repeat, and play or pause. Repeat goes back to the start of the sentence and says "Previous" for 2 seconds; a tap in that time goes to the sentence before.
- **Speed and Sleep** show what they are at without opening anything: the speed, and the minutes left of [the timer](#the-sleep-timer) or "Off". A touch opens what each one offers on top of the dock, and the voice goes on meanwhile. Choosing one applies it and closes them. A second touch on the control, a scroll by hand, Back, or playing a sentence closes them with nothing changed. A card that was open closes first. They do not cover what is spoken: the page moves it over them. With the phone on its side, where they lie over the page, it does so only when there is room for both.
- **One thing** at a time is on top of the dock: the card of a word, the choices of Speed or Sleep, or a notice. The notices are, the first that applies: that the audio cannot be played, that the timer ended, the way back to a place, or the way back to the voice. While the voice plays, the way back to it comes before the timer that ended, which is told again once the page is back.
- **Top bar.** The way to the Library, the chapter, the share heard, the minutes left and the [settings](settings.md) are there only while the voice is not leading: paused by the reader, or scrolled away. The status bar hides while the voice leads, and always with the phone on its side, where it would lie over the page and the dock at once.
- **Its look** is what the reader chose in the [settings](settings.md): the size of the text and the theme, and the Binding and the Palette of each Book.
- **Chapters** follow one another, and a new one comes in with its title. Before a chapter that is not on the phone the voice stops, and the end of the page names it and leads to the Book's chapters. A missing chapter is never skipped over. Play there repeats the last sentence, or goes on to the next chapter if it was imported meanwhile. The text of the next chapter is on the page before its audio starts, and it counts as being read only from then on. Reaching the end of a chapter by skipping while paused goes to the start of the next one, still paused. The skipped part does not count as heard.
- **The focus** of a keyboard or a screen reader is never behind the dock: the page moves to show the sentence that has it. With the phone on its side, where the card of a word lies over the page, it is not behind the card either. It goes into the choices of Speed or Sleep as they open, to the one that is chosen, and back to their control. Each option says what it is of, as in "Speed, 1x".
- **For a screen reader** each sentence is one element with its text, in the language of the Book, and the actions "Play from here", "Translate" and "Look up a word", each only when there is something for it. The last one opens the card of the first word that has something to offer, and takes the focus there; the card is one element, which is read when it changes, with the actions "Next word", "Previous word" and "Close". The double tap that means "activate" looks nothing up, since it does not say which word. The card leaves its pronunciation out, since Hear gives the sound. An open translation is an element of its own after its sentence, whose state says that it is shown. It is told when the voice stops before a missing chapter.
- **With a keyboard** the words of a sentence take the focus, and Enter looks up the first one. On the card, left and right go to the previous and the next word, and Page Up and Page Down scroll one whose words do not fit.
- **The focus and the card.** A card that was opened without a touch takes the focus, again after turning the phone. A screen reader can move to the start of the screen after that by itself. Closing it from the card itself or with Back, or going from it to the translation, takes the focus back to the sentence. When something else closes it, as Play or "Translate" in another sentence, the focus stays where it is.
- **Back** closes an enlarged image, then the settings, then the choices of Speed or Sleep, then the card of a word, then an open translation, and then leads to the Library.
- Opening the chapter that is already in the player leaves it where it is, so that nothing is interrupted. One that had ended starts over.
- When an import replaces the audio of the chapter in the player, it goes on in the new one: at the same sentence if that is the reading position, and otherwise from its start.

## Images, tables and formulas

Those between two paragraphs are never turned over, and images and tables are not said: the voice goes from one sentence to the next, and they go by with the page. A formula may be [said with its sentence or with the one beside it](formulas.md#where-a-formula-is-said), which stays as the one being spoken meanwhile.

- **Between two paragraphs** an image is shown whole, at most as wide as the page and half as tall as the screen. A figure is not made larger than its pixels, and a formula follows the size of the text. Its room is known before it is opened, so nothing moves when it is. The caption goes under it. When the package does not say how large an image is, or what it says cannot be true, which is a side under 1 or over 20,000 pixels, it takes the room of one of 4 by 3.
- **Inside a sentence** an image or a formula stands among the words, at the size of the text, and its line is no taller than the others. A drawing, or a formula written as text, has the color of its words, also in the spoken sentence, where it is turned over with them. Any other image keeps its colors. A touch counts for the nearer of a word and an image, and on an image in the middle of a word, for the image.
- **Raised and lowered characters** are smaller, and above or under the others.
- **A table** has its rows one under the other and its caption at the end. One wider than the page moves sideways, all its rows together, and a line under it shows which part is in sight. Moving it does not stop the following.
- **The colors.** A drawing takes the ink and the ground of the page in both themes, and keeps a hint of its own colors. One with a nearly black ground of its own stays dark in both themes. Any other image, such as a photograph or a chart, is as it is in the light. In the dark it is dimmer, but what is written on it in black over white can still be read, at 4.5 to 1 or more, and better once it is enlarged.
- **Following** goes by the sentences. A formula right after the sentence being spoken has to be comfortably in view with it, when both fit. A figure or a table does not count.
- **While a formula is said** after its sentence, the page follows it. Once the voice is past the words, the formulas up to the next sentence have to be comfortably in view, also those after a figure or a table: with the sentence when all of it fits, and otherwise as many as fit from the first on. The page does not go on early to the next sentence then. The formulas that open a chapter are followed in the same way before its first words. `saying`, above, has when this is, which is worked out from the times: what is left over in a sentence, before or after its words, is for formulas when it is a second or more, with 100 ms more for each character of the words there whose time is not known. Less is silence, and moves nothing.
- **A chapter** that follows another comes into view with its title, or without it when what opens the chapter leaves no room for its first sentence too.
- **An image that cannot be opened** keeps its room and says so there. One inside a sentence is an empty box.
- **Touching an image** opens it over the whole screen, with its caption. Two fingers zoom it, one moves it, and a double tap goes from whole to three times as large and back. The voice pauses, and goes on when the image closes only if it was speaking. "Close" and Back close it, and it stays open when the phone is turned. It closes by itself if the voice starts from outside, if its chapter is deleted, or if an import changes the chapter. A chapter read before the one of the voice then leaves the page, with those before it, and what is in sight stays where it is. While a card, choices or the settings are open, a touch on an image only closes those.
- **For a screen reader** an image between paragraphs is one element, with its description and its caption. Without either it is "Formula, no description" or "Image, no description". Its action is "Enlarge". A sentence says the description of each image in its place, and has an action to enlarge it. Raised and lowered digits and signs are said as such. All of it is in the language of the Book. An image that cannot be opened says so after its description. A table is one element for each row, or for the rows that one cell goes across, where each cell comes after the heading of its column. The enlarged image takes the focus, says that it is enlarged and how many times, has the actions "Zoom in" and "Zoom out" unless it cannot be opened, and gives the focus back when it closes.
- **With a keyboard**, Enter enlarges the image that has the focus. In it, plus and minus zoom and the arrows move. Left and right move a wide table. An image inside a sentence has no focus of its own: Enter on a sentence with no word to look up enlarges its first image, and the others cannot be reached with a keyboard alone.

## Away from the screen

- Audio keeps playing with the phone locked, with another app open, and after the app is closed while it plays.
- The next chapter follows with no screen open, and a missing one stops the audio. Skipping past the end while paused also leads to the next chapter, which waits paused at its start.
- The lock screen shows the chapter, the Book and its cover, with play, pause, back 10 seconds and forward 10 seconds. Once the system has stopped the app, play is in the system's media controls panel instead, and works without unlocking the phone.
- A headset or car button for the previous track goes back 10 seconds. It never restarts the audio.
- Unplugging the headphones pauses the audio. It stays paused.
- An incoming call pauses the audio, which continues when the call ends. Another app that needs the sound for a moment has the same effect. Meanwhile the reading screen stays as while the voice speaks, with Pause in its dock, and pausing there keeps it from continuing.

## The sleep timer

It stops the voice by itself after 10, 20, 30 or 45 minutes, or at the end of the chapter.

- It counts real time, whatever the speed, and only while the voice speaks. Hear does not count.
- It works with the phone locked and with the app closed while it plays. It goes when the system ends the app, and when the chapter in the player is [deleted](library.md#deleting).
- The minutes left are rounded up. Those to the end of the chapter are the ones the voice takes at its speed.
- The voice fades out and ends at the chosen time: over the last 10 seconds, or the last 3 of a chapter. How loud it is depends only on the time left, so pausing, jumping back, or choosing another timer never leaves it low. Once it stopped it is whole again.
- At the end of the chapter, the chapter counts as heard and the next one waits paused at its start, when it is on the phone. A timer of minutes goes on into the next chapter. One for the end of the chapter is for the chapter the voice is in, also after the reader skips or goes to another.
- After it ends, Sleep is at "Off" again.
- **A notice** says that the timer ended, also when the app is opened again the next morning. It leads back to the sentence where the timer was set, unless the voice is still there or that sentence is not on the phone any more. It stays until something is played, until Sleep is set again, also to "Off", or until the chapter where the timer was set is [deleted](library.md#deleting). Two ways of starting the voice keep it: "Continue" in the Library, and closing what was looked up. Pausing keeps it too. A screen reader says it once, also when it comes back after something else took its place.

The rules for the time left, the real time that a piece of audio takes at a speed, and the sound are in [`cases/sleep-timer.json`](cases/sleep-timer.json). Every reader runs them as tests. In each case the timer `choose` is set with `chapterMs` of audio left in the chapter, at `speed`, which is 1 when it is not there. Then the voice speaks for the `ms` of `play`, is paused for those of `wait`, or jumps back those of `back` in the audio. At the end `volume` goes from 0 to 1.

## Continuing from the same place

Besides the [reading position of each Book](library.md#reading-position), the reader remembers the one audio that was in the player and the position reached in it. Play continues from there after a pause of any length, after the system has stopped the app, after the app is closed and after the phone restarts, both in the app and from the system's own playback controls.

- The position is saved at every pause and every jump, and every 5 seconds while playing. If the app is killed while it plays, at most those 5 seconds are heard again.
- Audio that played to its end, with no next chapter on the phone, starts over.
- A file whose format does not allow jumping starts over, and its skip buttons do nothing.
- A saved position that cannot be read counts as none, and so does one in a chapter that is not on the phone any more.

The rules for what is remembered are in [`cases/playback-position.json`](cases/playback-position.json). Every reader runs them as tests. Each case starts with nothing saved, takes its `steps` in order and ends with the expected `resume`, where `null` means there is nothing to continue. The steps are:

| `do` | Meaning |
| --- | --- |
| `choose` | The person chooses an audio. |
| `reach` | Playback of an audio reports its position. |
| `finish` | An audio plays to its end. |
| `restart` | The app stops and starts again, keeping only what it saved. |
| `forget` | An audio is deleted from the phone. |
| `damage` | What the app saved becomes unreadable. |
