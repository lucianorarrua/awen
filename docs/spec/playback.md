# Playback

The reader plays one chapter of the [Library](library.md) at a time. There is no reading screen yet: a plain player stands in for it.

## Screen

- It shows the Book's title, the chapter's title, the position, and the length once it is known. It has buttons to play or pause, go back 10 seconds, go forward 10 seconds and go back to the Library.
- Opening the chapter that is already in the player leaves it where it is, so that nothing is interrupted. One that had ended starts over.
- When an import replaces the audio of the chapter in the player, it goes on in the new one: at the same sentence if that is the reading position, and otherwise from its start.
- When the audio cannot be played, it says so and asks to import the chapter again.

## Away from the screen

- Audio keeps playing with the phone locked, with another app open, and after the app is closed while it plays.
- The lock screen has play, pause, back 10 seconds and forward 10 seconds. Once the system has stopped the app, play is in the system's media controls panel instead, and works without unlocking the phone.
- A headset or car button for the previous track goes back 10 seconds. It never restarts the audio.
- Unplugging the headphones pauses the audio. It stays paused.
- An incoming call pauses the audio, which continues when the call ends. Another app that needs the sound for a moment has the same effect.

## Continuing from the same place

Besides the [reading position of each Book](library.md#reading-position), the reader remembers the one audio that was in the player and the position reached in it. Play continues from there after a pause of any length, after the system has stopped the app, after the app is closed and after the phone restarts, both in the app and from the system's own playback controls.

- The position is saved at every pause and every jump, and every 5 seconds while playing. If the app is killed while it plays, at most those 5 seconds are heard again.
- Audio that played to its end starts over.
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
