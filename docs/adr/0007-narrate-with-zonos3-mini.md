# Narrate with ZONOS3-Mini

Books are narrated with ZONOS3-Mini, using its small audio decoder. In a listening test it was the only shortlisted model that could both act a line and get through a book in about a night on a laptop with no graphics card. Its full decoder sounds slightly clearer and takes about three times as long, so it is an option for a book or a chapter, not the default. The starting Narrators are Savannah for nonfiction, and Rupert or Thaddeus for novels.

## Considered Options

- **Kokoro-82M.** Twice as fast, with more voices and no licensing doubt, and it reads plain narration well. It cannot act: an angry line sounds like any other. One model to install and tune beats two, so it is left as a possible second adapter.
- **Ming-3.0-tts-0.5B and Libra-TTS.** Expressive, but a long book would take two to three days or more.

## Consequences

- **The bundled voices are an exception to [ADR 0002](0002-agpl-license.md).** The weights allow commercial use, but one of the authors has said the voices probably will not. That is accepted for personal use. They have to be replaced before awen becomes a product, and they are never copied into the repo.
- The model sometimes adds or drops words, so nothing it says is trusted: every passage is transcribed, compared with the text, and redone when they differ.
- Passages come out at different volumes, so each one is levelled.
- It gives no timings. Each sentence is said on its own, so its place in the audio is known exactly; a separate aligner has to place the words inside it.

Evidence: [voice audition](../research/voice-audition.md).
