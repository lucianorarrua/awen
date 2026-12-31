# Product

<!-- impeccable:product-schema 1 -->

## Platform

android

## Stack

The product is a native Android app: Kotlin, Jetpack Compose and Media3 ([ADR 0003](docs/adr/0003-native-android-app.md)).

The design medium is mobile web: static HTML and CSS under `design/`, looked at on a phone. It is the visual reference for the Compose app. It is never shipped, never becomes a web client, and its code is not ported. What carries over is the look, the behavior and the tokens in DESIGN.md.

`Platform` stays `android` because that is what people install. Impeccable commands that work on the prototype pass `--target design/<file>.html`, which makes them take their web path (detector, live mode, browser captures). Without a target they load the native Android guidance, which is the right one for Compose code and the wrong one for the prototype.

## Users

The first user is the person who builds awen: a Spanish speaker who reads books in English to improve their English, in bed before sleeping. They hold the phone in their right hand and do everything with that thumb. Their eyesight is fine at a normal text size; what tires them in the dark is brightness and hard contrast.

awen is open source and may become a product, so someone else who reads in a language they are learning has to understand the reader without being taught.

## Product Purpose

awen turns a Book the reader owns into a synchronized audiobook, to practice a language by reading and listening at the same time. It exists because an audiobook does not show the text, an ebook does not speak, and apps that do both only offer their own catalog.

It succeeds when the reader can follow a Book in bed without losing their place, understand a word or a sentence without leaving the page, and fall asleep without losing anything.

## Positioning

Any Book the reader owns, read aloud by a Cast and prepared sentence by sentence in advance, with a Contextual Translation of each word as it is used at that point. Everything lives on the phone and works with no internet.

## Operating Context

- In bed, in the dark, one-handed, often drowsy. Also on trips, with no connection.
- Eyes and ears together: the text is followed while it is spoken. Audio also continues with the screen locked and the eyes closed.
- Books are prepared on a laptop beforehand and imported as Book Packages, whole or a few chapters at a time, so a Book can have missing chapters.
- Vocabulary comes from [GLOSSARY.md](GLOSSARY.md). Decisions are in [docs/adr/](docs/adr), and what the app does today is in [docs/spec/](docs/spec).

## Capabilities and Constraints

Planned for the MVP (issue #3), not yet built unless `docs/spec/` says so:

- **Reading (#9).** Each sentence has its own block, with play on the left and translate on the right. Paragraphs are set apart by more space. The sentence being spoken is highlighted and kept in view; scrolling away by hand is respected until the reader asks to return. Playback stops at a missing chapter, says which one, and never skips it. A chapter can have 500 sentences.
- **Looking things up (#14).** Tapping a word opens a small card with its pronunciation, its meaning in that sentence and a control to hear it. The card never covers the tapped word, including at the largest text size. A word inside an expression shows the whole expression. Playback pauses while a card or a translation is open, and continues on closing only if it was playing. A word may have no translation or no timings.
- **Settings (#17).** Speed from 0.5x to 1.5x, text size, a light theme, a dark theme and one that follows the phone, and a sleep timer that fades out after a chosen time or at the end of the chapter.
- **Library (#8).** Books with cover, title, author and progress; chapters, including the ones not imported yet.
- **Binding and Palette (no issue yet).** Each Book is read in one of two Bindings, woven or ruled. The Book Package may suggest one by name, never by its colors; what the reader chooses on the phone wins and survives importing more chapters. Without a suggestion, or with one the app does not know, it is ruled. Binding and Palette are separate, so that more Palettes can be added later; for now each Binding has one. Light and dark are a third, independent choice.
- Only the sentence is highlighted, never the word being spoken, even though word timings exist.
- Languages are data. English books with Spanish translations are what is tested, and the interface is in English for now.

Out of scope: search, favorites, genres, accounts, sharing, a catalog, statistics.

## Brand Commitments

- The name is awen, in lowercase: Welsh for poetic inspiration.
- The look is its own. It is not modeled on another app, and it is neither stock Material 3 nor the typical AI-generated look.
- Practice stays calm: no streaks, points, games or reminders.

There is no logo, palette or typeface to preserve. The current launcher icon is a placeholder.

## Evidence on Hand

- `apps/android/` imports Book Packages into a Library and plays their chapters, with the screen locked too. Its reading screen shows the text and follows the voice sentence by sentence.
- There are no real Book Packages, covers or user testimonials in the repo, and none may be invented as real. Books the user owns, generated audio and excerpts from them never enter the repo: prototypes use public-domain texts, with translations written for the prototype and labeled as such.

## Product Principles

1. **The text leads.** Everything else steps back while someone is reading.
2. **Never lose the place.** Not by scrolling, looking something up, locking the phone, a missing chapter or falling asleep.
3. **Made for a sleepy thumb.** What is used most is reachable with the right hand, easy to hit in the dark, and harmless when hit by mistake.
4. **Say what is happening, quietly.** A missing chapter, a missing translation or a running timer is stated plainly, with no alarm and no dead control.
5. **Calm by omission.** Nothing asks for attention, counts, rewards or nags.

## Accessibility & Inclusion

- Low brightness and soft contrast in the dark matter most, without dropping text below WCAG AA contrast.
- Text size follows Android's font scale and awen's own setting. Nothing is cut off at the largest size.
- Touch targets are at least 48 dp. Controls are named for TalkBack.
- State is never shown by color alone. The system's reduced-motion setting is respected.
