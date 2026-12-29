# Chapters are generated ahead of time and live on the phone

The pipeline runs on a laptop, and everything a chapter needs (text, audio, timings and translations) is imported to the phone before reading. Reading and listening must work with the laptop off and with no internet, in bed or on a trip, so there is no server that generates or streams audio on demand. A book can be brought over whole or a few chapters at a time, so that reading can start before all of it is generated.

## Considered Options

- **Generate each chapter when it is opened.** Needs the laptop reachable while reading, and rules out slower, more expressive voices.
- **Whole books only.** Simpler, but a long book can take a night or more to generate before the first page can be read.

## Consequences

- The reader has to handle a book with missing chapters: it lists them as not imported, stops at the gap, and never skips over one.
- Deleting a chapter must not break a Saved Word, so saving one copies its sentence's audio.
- Generation has to survive being paused and resumed, and offers a sample before committing to a book.
