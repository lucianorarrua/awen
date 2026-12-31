# Generating chapters

`generate <book.epub> --translate-to <language>` narrates chapters of a Book into one [Book Package](book-package.md). The Book has to be [inspected](inspect.md) first, because its chapters are the sections that the person chose to narrate. The voice and the transcriber have to be [set up](narration.md#setting-up), and the Narrator [chosen](narration.md#choosing-the-narrator).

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
- `--decoder` is `small` or `full`, for the chapters of this run. By default, the Book's.

## What it does

The Narrator reads the chapters, [sentence by sentence](narration.md#passages), and each passage is [checked against its text](narration.md#checking-what-was-said). It shows how many passages are done and about how long is left, going by how long those of this run took, except the first, which also waits for the model to start. Then each chapter as it is done, with its length, and at the end where the package is and its size.

After that it says how many passages were said again, their share, and how long transcribing and saying again took in this run. Then it lists the passages a person should listen to, those that still differ: for each, the chapter, where it starts in the chapter's audio, rounded down to the second, its text, and which words were added, not heard or heard as others. Of a very long passage it shows the start, and the first of its differences.

When chapters generated before were read by another Narrator, and are not among those of this run, it warns and lists them. An existing package with the same name is replaced, but only once the new one is complete: when something fails or the command is stopped, the old one stays as it was and nothing else is left behind. The passages that were already said are kept, so running it again continues from there.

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
| No Narrator was chosen | to choose it first, and the command for it |
| The Narrator that was chosen is not a voice of the model any more | which one it is, to choose another, and the command for it |
| The voice or the transcriber is not set up, or a file is missing | to run `setup` |
| The full decoder is asked for and is not there | its size, and the command that gets it |
| The Book is not in English | that only English can be narrated for now |
| A model stops, or cannot say or hear a sentence | what happened, with how the sentence starts when it could not be said, or where to read it |
| The output is a folder | that, and its full path |
| `ffmpeg`, which writes the audio, is missing | that, before anything is said |
| `ffmpeg` fails | that, and what it complained about |

It exits with the same codes as inspecting.
