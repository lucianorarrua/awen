# The pipeline is TypeScript, with models behind ports

The pipeline is a TypeScript command-line program built as ports and adapters, so that a voice, a language model or an input format can be swapped without touching the rest. Speech and alignment models run as external programs behind their adapters; any Python they need stays inside that adapter. Under narrate, the speech model only says one text in one voice: caching, levelling and pauses are the same for any model and stay outside its adapter.

Ports are named for what the pipeline needs, not for the technology: read the book, narrate, hear back what was narrated, find each word in the audio, translate, read formulas aloud, work out who is speaking, choose voices, and keep progress. The four that use a language model share one connection but stay separate ports, so one can move to another provider alone. Three functions that run `ffmpeg` are handed in the same way: one writes the audio, one prepares the images that chapters show, and one puts the images of formulas on white for the language model.

## Considered Options

- **Python.** The natural home of speech models, but the shortlisted ones run as standalone programs, and calling Claude Code safely on a subscription is already solved in TypeScript code we can adapt.
- **One general language model port.** Fewer interfaces, but callers would depend on prompts, and changing provider would be all or nothing.
