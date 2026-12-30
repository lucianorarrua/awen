# Playback

The reader plays one audio file chosen from the phone's storage. There is no Library, text or styling yet.

## Screen

- With nothing chosen, it says so and offers to choose an audio file.
- With an audio chosen, it shows the file's name, the position, and the length once it is known. It has buttons to play or pause, go back 10 seconds, go forward 10 seconds and choose another file.
- Choosing a file starts playing it from the beginning, even when it is the file already chosen.
- When the file cannot be played, for example because it was deleted, it says so and asks to choose it again.

## Away from the screen

- Audio keeps playing with the phone locked, with another app open, and after the app is closed while it plays.
- The lock screen has play, pause, back 10 seconds and forward 10 seconds. Once the system has stopped the app, play is in the system's media controls panel instead, and works without unlocking the phone.
- A headset or car button for the previous track goes back 10 seconds. It never restarts the audio.
- Unplugging the headphones pauses the audio. It stays paused.
- An incoming call pauses the audio, which continues when the call ends. Another app that needs the sound for a moment has the same effect.

## Continuing from the same place

The reader remembers one audio and the position reached in it. Play continues from there after a pause of any length, after the system has stopped the app, after the app is closed and after the phone restarts, both in the app and from the system's own playback controls.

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
