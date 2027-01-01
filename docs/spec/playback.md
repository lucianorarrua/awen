# Playback

The reader plays one chapter of the [Library](library.md) at a time, and the reading screen shows its text. Its look and layout are in [`DESIGN.md`](../../DESIGN.md) and `design/reader.html`; this says what it does.

The rules that decide which sentence is spoken, where the voice is inside it, what Repeat does, when the way back is offered and what follows a chapter are in [`cases/reading.json`](cases/reading.json). Every reader runs them as tests. Sentences are counted from 0, and times are in milliseconds.

| Cases | Meaning |
| --- | --- |
| `spoken` | Which of the sentences that start at `starts` is being spoken at `ms`. |
| `characters` | How far into a sentence, in code points, the voice is at `ms`: where the word being said starts, or without word times the same share of the text as of its time. |
| `repeat` | Where each tap on Repeat goes, with `spoken` the sentence being spoken then. |
| `wayBack` | After the `jumps`, the sentence the way back leads to at `atMs`, or `null`. |
| `after` | What follows the chapter that starts at `start`, where `contents` lists the chapters and `chapters` those on the phone. |

## The reading screen

- **The page.** The chapter's title and the Book's, then every sentence in a block of its own, with more room between paragraphs. It opens with the reading position in sight, paused or playing as it was asked.
- **The spoken sentence** is turned over to the other color, whole. With animations removed on the phone, nothing sweeps or glides.
- **Following.** The text rests while the spoken sentence is comfortably in view and glides only when it is not, over 700 ms, starting 750 ms before the next sentence, even when that one opens the next chapter. While paused, or with animations removed on the phone, it does not start early: with animations removed the page jumps when the next sentence starts. A sentence too far away to glide to, as after a long jump, comes in with a short fade instead. A sentence that does not fit is followed line by line. Scrolling by hand, by any means the phone offers, stops the following until "Back to the voice", until the reader plays or repeats, or until following would not move the page. The phone does not turn its screen off while the voice speaks and the reading screen is open.
- **Play in a sentence** is the whole margin on its left, out to the edge of the screen; with large text it is the left half of a row under the sentence. It plays from the start of that sentence, and the sentence being spoken shows the repeat sign instead. After a jump of more than one sentence, "Back to where you were" stays for 10 seconds, and a second jump in that time keeps the first place.
- **Controls of the sentences.** While the voice leads, only the spoken sentence shows its icons. The others come back on pause, or when the page is scrolled away. Their margins always answer.
- **Translate** has an icon beside each sentence that has a translation. It does nothing yet.
- **The dock** shows how much of the chapter was heard, and has Repeat and play or pause. Repeat goes back to the start of the sentence and says "Previous" for 2 seconds; a tap in that time goes to the sentence before.
- **One notice** at a time is on top of the dock: that the audio cannot be played, the way back to a place, or the way back to the voice.
- **Top bar.** The way to the Library, the chapter, the share heard and the minutes left are there only while the voice is not leading: paused, or scrolled away. The status bar hides while the voice leads.
- **The Book's look.** The Binding is the one the Book suggests, `woven` or `ruled`, and `ruled` when it suggests none or one the reader does not know. `woven` wears `heather`, and `ruled` wears `oxblood`. The theme and the text size follow the phone.
- **Chapters** follow one another, and a new one comes in with its title. Before a chapter that is not on the phone the voice stops, and the end of the page names it and leads to the Book's chapters. A missing chapter is never skipped over. Play there repeats the last sentence, or goes on to the next chapter if it was imported meanwhile. The text of the next chapter is on the page before its audio starts, and it counts as being read only from then on. Reaching the end of a chapter by skipping while paused goes to the start of the next one, still paused. The skipped part does not count as heard.
- **The focus** of a keyboard or a screen reader is never behind the dock: the page moves to show the sentence that has it.
- **For a screen reader** each sentence is one element with its text, in the language of the Book, and the action "Play from here". It is told when the voice stops before a missing chapter.
- **Back** leads to the Library.
- Opening the chapter that is already in the player leaves it where it is, so that nothing is interrupted. One that had ended starts over.
- When an import replaces the audio of the chapter in the player, it goes on in the new one: at the same sentence if that is the reading position, and otherwise from its start.

## Away from the screen

- Audio keeps playing with the phone locked, with another app open, and after the app is closed while it plays.
- The next chapter follows with no screen open, and a missing one stops the audio. Skipping past the end while paused also leads to the next chapter, which waits paused at its start.
- The lock screen shows the chapter, the Book and its cover, with play, pause, back 10 seconds and forward 10 seconds. Once the system has stopped the app, play is in the system's media controls panel instead, and works without unlocking the phone.
- A headset or car button for the previous track goes back 10 seconds. It never restarts the audio.
- Unplugging the headphones pauses the audio. It stays paused.
- An incoming call pauses the audio, which continues when the call ends. Another app that needs the sound for a moment has the same effect. Meanwhile the reading screen stays as while the voice speaks, with Pause in its dock, and pausing there keeps it from continuing.

## Continuing from the same place

Besides the [reading position of each Book](library.md#reading-position), the reader remembers the one audio that was in the player and the position reached in it. Play continues from there after a pause of any length, after the system has stopped the app, after the app is closed and after the phone restarts, both in the app and from the system's own playback controls.

- The position is saved at every pause and every jump, and every 5 seconds while playing. If the app is killed while it plays, at most those 5 seconds are heard again.
- Audio that played to its end, with no next chapter on the phone, starts over.
- A file whose format does not allow jumping starts over, and its skip buttons do nothing.
- A saved position that cannot be read counts as none.

The rules for what is remembered are in [`cases/playback-position.json`](cases/playback-position.json). Every reader runs them as tests. Each case starts with nothing saved, takes its `steps` in order and ends with the expected `resume`, where `null` means there is nothing to continue. The steps are:

| `do` | Meaning |
| --- | --- |
| `choose` | The person chooses an audio. |
| `reach` | Playback of an audio reports its position. |
| `finish` | An audio plays to its end. |
| `restart` | The app stops and starts again, keeping only what it saved. |
| `damage` | What the app saved becomes unreadable. |
