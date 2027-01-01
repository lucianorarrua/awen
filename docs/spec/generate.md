# Generating chapters

`generate <book.epub> --translate-to <language>` translates and narrates chapters of a Book into one [Book Package](book-package.md). The Book has to be [inspected](inspect.md) first, because its chapters are the sections that the person chose to narrate. The voice, the transcriber and the aligner have to be [set up](narration.md#setting-up), and the Narrator [chosen](narration.md#choosing-the-narrator).

## Choosing chapters

Chapters are numbered from 1, counting only what is narrated.

- `--chapters` takes numbers and ranges, such as `2` or `1,3-5`. Order and repetition do not matter: a package always has them in the order of the Book.
- Without it, in a terminal, the person marks them in a list where none is marked at first. Cancelling generates nothing.
- Without it and without a terminal, it only lists them with their numbers.

## Options

- `--translate-to` is the language of the [Contextual Translations](#translating). It has to be said.
- `--language` is the language of the Book. It is needed when the file does not say it, or says it with something other than a language code, and it wins over what the file says.
- `--output` is the file to write, which has to end in `.awen`. By default it goes in the current folder and is named after the EPUB, with the numbers of its chapters unless it has them all: `alice 1,3-5.awen`. A long list of numbers becomes how many there are, `alice 40 chapters.awen`, and a very long name is cut.
- `--binding` suggests a Binding by name. Any name is accepted, and without this there is no suggestion.
- `--decoder` is `small` or `full`, for the chapters of this run. By default, the Book's.

## What it does

First it checks that the package can be written where it goes, and that `ffmpeg`, which writes its audio, is there. Then the chapters are [translated](#translating). After that the Narrator reads them, [sentence by sentence](narration.md#passages), and each passage is [checked against its text](narration.md#checking-what-was-said). When all the passages of a chapter are said, [each word is placed](narration.md#placing-the-words) in its audio. It shows how many passages are done and about how long is left, going by how long those of this run took, except the first of each chapter, which also waits for the model to start. That does not count placing the words, whose progress is shown apart when a chapter gets there. Then each chapter as it is done, with its length, and at the end where the package is and its size.

After that it says whether every word has a place in the audio, or how many have none, and how long aligning took in this run, and lists the sentences that the aligner could not work with. It also says how many passages were said again, their share, and how long transcribing and saying again took in this run. Then it lists the passages a person should listen to, those that still differ: for each, the chapter, where it starts in the chapter's audio, rounded down to the second, its text, and which words were added, not heard or heard as others. Of a very long passage it shows the start, and the first of its differences.

When chapters generated before were read by another Narrator, and are not among those of this run, it warns and lists them. An existing package with the same name is replaced, but only once the new one is complete: when something fails or the command is stopped, the old one stays as it was and nothing else is left behind. What was already translated and the passages that were already said are kept, so running it again continues from there.

The cover is the one that the EPUB names, in JPEG, PNG, GIF or WebP and of up to 20 MB. When there is none like that, it says so and goes on.

The authors are those that the EPUB names, without those it says only did something else, such as a translator or an illustrator.

## Translating

A language model translates every sentence of the chapters as it is used in the Book, and gives each word that carries meaning its meaning in that sentence and its pronunciation in the International Phonetic Alphabet. An expression, such as "give up", has one meaning for all its words, also when they are apart. Words with no meaning of their own where they are, such as articles, have none.

For a Book whose language is plain `en`, the pronunciation is General American, whatever the accent of the Narrator. With a country, such as `en-GB`, the model is only told that language.

The model is Claude Sonnet, asked through Claude Code (`claude -p`) with the subscription of whoever runs the command ([ADR 0004](../adr/0004-language-model-through-claude-code.md)). No API key reaches it, and it does not start unless Claude Code is signed in with a subscription and holds no key. Before sending anything it says that the text of the chapters goes to Anthropic, that this uses the plan's limit, and that it costs money if the account has usage credits turned on.

The sentences are sent in batches of about 300 words of one chapter, with the Book's title and authors and the chapter's title. A sentence also comes with the three before it, unless the previous one is in the same request. Each answer is checked against its sentence before it is kept: a meaning is only taken for words that are in the sentence, each word once. A sentence whose answer does not fit, or that leaves a word that carries meaning without one, is asked for again, up to three times in all. Which words may have none is only known for English. Some of them, such as "have", "do", "will", "it" and "there", have a meaning in some sentences and not in others, so when the model leaves out one that has it, nothing notices.

A request that gets no answer that can be used, such as one that the model's safeguards refuse, is not repeated as it was. It is split in halves, down to the sentence that causes it, which is left without translation and is not given as context to those that follow. A batch takes at most ten requests, counting those that ask again. What is left then keeps what it got, and the run goes on. It only stops after twenty requests in a row, in one batch or in several, that give no translation that can be used, or when the whole run gets none and none of the sentences of these chapters was translated before. A translation with words still missing counts as one that can be used.

Each sentence is saved after every answer, with how many it took, so what is finished is not asked for twice and what is not goes on with the tries it had left. A request with no answer does not count as a try. A run where everything was already translated asks nothing. At the end it says how many requests it made and how many tokens they read and wrote. Then it lists the sentences that are not fully translated, with the words that have no meaning, and only the start when it is very long. Those without any translation are asked for again in the next run.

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
| The voice, the transcriber or the aligner is not set up, or a file is missing | to run `setup` |
| The full decoder is asked for and is not there | its size, and the command that gets it |
| The Book is not in English | that only English can be narrated for now |
| A model stops or gives an answer that makes no sense, or the voice or the transcriber cannot say or hear a sentence | what happened, with how the sentence starts when it could not be said, or where to read it |
| Claude Code is not installed, or is not on a subscription | that, and how to sign in |
| The plan's limit is reached | when it renews, as Claude Code says it, and to run the same command again |
| Another model than the one asked for answers | which one, and nothing of that answer is kept |
| The model gives nothing that can be used, in twenty requests in a row or in the whole run | what it said |
| The output is a folder | that, and its full path |
| `ffmpeg`, which writes the audio, is missing | that, before anything is said |
| `ffmpeg` fails | that, and what it complained about |

It exits with the same codes as inspecting.
