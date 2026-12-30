# Generating chapters

`generate <book.epub> --translate-to <language>` turns chapters of a Book into one [Book Package](book-package.md). The Book has to be [inspected](inspect.md) first, because its chapters are the sections that the person chose to narrate.

**There is no voice yet.** The audio is silence that lasts about as long as reading each sentence aloud would, with matching timings, and the command says so.

## Choosing chapters

Chapters are numbered from 1, counting only what is narrated.

- `--chapters` takes numbers and ranges, such as `2` or `1,3-5`. Order and repetition do not matter: a package always has them in the order of the Book.
- Without it, in a terminal, the person marks them in a list where none is marked at first. Cancelling generates nothing.
- Without it and without a terminal, it only lists them with their numbers.

## Options

- `--translate-to` is the language of the Contextual Translations. It has to be said, and goes in the package even though nothing is translated yet.
- `--language` is the language of the Book. It is needed when the file does not say it, or says it with something other than a language code, and it wins over what the file says.
- `--output` is the file to write, which has to end in `.awen`. By default it goes in the current folder and is named after the EPUB, with the numbers of its chapters unless it has them all: `alice 1,3-5.awen`. A long list of numbers becomes how many there are, `alice 40 chapters.awen`, and a very long name is cut.
- `--binding` suggests a Binding by name. Any name is accepted, and without this there is no suggestion.

## What it does

It shows each chapter as it is done, with its length, and at the end where the package is and its size. An existing package with the same name is replaced, but only once the new one is complete: when something fails or the command is stopped, the old one stays as it was and nothing else is left behind.

The cover is the one that the EPUB names, in JPEG, PNG, GIF or WebP and of up to 20 MB. When there is none like that, it says so and goes on.

The authors are those that the EPUB names, without those it says only did something else, such as a translator or an illustrator.

## When it cannot go on

It says the same as [inspecting](inspect.md#when-it-cannot-go-on) about a file that cannot be read. Also:

| Situation | What it says |
|---|---|
| Nothing was chosen for this Book | to choose first, and the command for it |
| This copy is divided differently than when it was chosen, and the choice does not settle every section | that, and to check the choice |
| The language of the Book is not known | to say it with `--language` |
| There is no chapter with that number | how many there are |
| The output is a folder | that, and its full path |
| `ffmpeg`, which writes the audio, is missing or fails | that, and what it complained about |

It exits with the same codes as inspecting.
