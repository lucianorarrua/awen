# Generating chapters

`generate <book.epub> --translate-to <language>` translates and narrates chapters of a Book into one [Book Package](book-package.md). The Book has to be [inspected](inspect.md) first, because its chapters are the sections that the person chose to narrate. The voice, the transcriber and the aligner have to be [set up](narration.md#setting-up), and the Narrator [chosen](narration.md#choosing-the-narrator).

## Choosing chapters

Chapters are numbered from 1, counting only what is narrated.

- `--chapters` takes numbers and ranges, such as `2` or `1,3-5`, or `all` for the whole Book. Order and repetition do not matter: a package always has them in the order of the Book.
- Without it, in a terminal, the person marks them in a list where none is marked at first. Cancelling generates nothing.
- Without it and without a terminal, it only lists them with their numbers.

## Options

- `--translate-to` is the language of the [Contextual Translations](#translating). It has to be said.
- `--language` is the language of the Book. It is needed when the file does not say it, or says it with something other than a language code, and it wins over what the file says.
- `--output` is the file to write, which has to end in `.awen`. By default it goes in the current folder and is named after the EPUB, with the numbers of its chapters unless it has them all: `alice 1,3-5.awen`. A long list of numbers becomes how many there are, `alice 40 chapters.awen`, and a very long name is cut.
- `--binding` suggests a Binding by name. Any name is accepted, and without this there is no suggestion.
- `--decoder` is `small` or `full`, for the chapters of this run. By default, the Book's.

## What it does

It is made to be left alone for hours. Before it starts it checks everything that can be known by then: the models, that `ffmpeg` can write Opus, that the package can be written where it goes, that the language model can be asked, when something is left to translate, that there is room on the disk, and that `ffmpeg` can read and write images, when there are any to prepare. Any of those that is wrong stops it there.

Then it prepares the [images](#images-tables-and-formulas) of the chapters. How much room they take is only known after that: until then, those not prepared yet count as much as they take in the EPUB. So it checks the room on the disk again. Then it says [about how long it will take](#how-long-it-takes), and goes chapter by chapter, in the order of the Book:

1. What is left of the chapter is [translated](#translating).
2. The Narrator reads it, [sentence by sentence](narration.md#passages), and each passage is [checked against its text](narration.md#checking-what-was-said).
3. When all its passages are said, [each word is placed](narration.md#placing-the-words) in its audio.
4. The finished chapter is kept in the data folder, and in `narration.json` who read it and what it was kept as.
5. The package is written again with every chapter of this command that is finished, whichever run made it. So each one can be taken to the phone while the rest is being made: importing the package again adds the new ones.

A chapter with formulas is only made once a person has [checked how they are read](formulas.md). Until then it [waits](formulas.md#generating), and the others go on.

While it reads it shows how many passages are done and about how long the reading has left, going by how long those of this run took, except the first after the voice starts. That does not count translating or placing the words, whose progress is shown apart. Each chapter is listed when it is done, with its length.

A package that was already there with that name stays as it was until the first chapter of this run is done. When there is none, the chapters that earlier runs finished go into one before anything else. It is always replaced in one step, so it is never half written, and stopping the command leaves nothing else behind.

When chapters generated before were read by another Narrator, and are not among those of this run, it warns and lists them.

### How long it takes

The estimate counts only the words that are left: to say and check, to place and to translate. It goes by how long each of these took in earlier runs on this computer, for any Book, with the same models. Until there are any, it takes 0.52 seconds a word to say and check with the small decoder, or 1.56 with the full one, 0.17 to place and 0.12 to translate, as measured on a laptop with 8 cores. The first words measured count together with 500 at those speeds, so that a short chapter does not decide alone. A chapter that was cut short while its words were being placed counts whole for that step. A passage that was already said and only has to be listened to, as after a change of transcriber, counts as nothing to say. With nothing left, it says nothing.

### When something fails

What goes wrong with one chapter fails only that chapter. It is said at once, with the reason, and the next one starts with the models started again. That includes a sentence that the voice cannot say, a model that stops or gives an answer that makes no sense, and `ffmpeg` failing. A chapter that fails is not tried again in the same run: a sentence that the voice cannot say would fail the same way, and after a model that stopped, the same command continues from what was kept.

A chapter that an earlier run finished, and that is only made again to [place words that the aligner could not](narration.md#placing-the-words), stays in the package when that fails. Each run tries those words again, and puts the whole chapter together and encodes it again, also when nothing improves.

Only what leaves nowhere to save ends the run halfway: no room left on the disk, or a package or a `narration.json` that cannot be written or read any more. The report comes before the error, and what was finished is kept.

### Continuing

Running the same command again continues, also after the computer was turned off in the middle. A finished chapter is not narrated again, and its audio is not encoded again when only translations were missing. In one that was halfway, what was already translated, said, heard and placed is kept. A chapter is made again when its text, how its formulas are read, the Narrator, the decoder, a model or the way of checking and putting it together changes, and even then the passages that did not change are not said again.

### The report

At the end it says, about the chapters that were asked for and not only those of this run:

- how many are made, and where the package is, with its size
- which [wait](formulas.md#generating) for their formulas to be checked, and the command for it
- which failed and why, which are in the package as they were made [before their formulas were read as now](formulas.md#generating), and, when the run ended early, which were not reached and which are finished but not in a package that it wrote
- the chapters whose translating was cut short and why, why translating stopped for good, if it did, and which chapters were made without full translation, because of any of those or because their requests ran out before some sentences had their turn
- when any of those left something to do, or an image that [another run could prepare](#images-tables-and-formulas), the command that does it
- how many requests the translation took and how many tokens they read and wrote, and the sentences that are not fully translated
- what the Book shows in these chapters and the package does not: for each, the chapter, the file in the EPUB, when it has one, and why. Of a long list it shows the start
- whether every word has a place in the audio, or how many have none, and the sentences that the aligner could not work with
- how many passages were said again, and their share
- the passages a person should listen to, those that still differ: for each, the chapter, where it starts in the chapter's audio, rounded down to the second, its text, how it was to be read when it has formulas, and which words were added, not heard or heard as others. Of a very long passage it shows the start, and the first of its differences

It also says how long placing the words, and transcribing and saying again, took in this run.

The cover is the one that the EPUB names, in JPEG, PNG, GIF or WebP and of up to 20 MB. When there is none like that, it says so and goes on.

The authors are those that the EPUB names, without those it says only did something else, such as a translator or an illustrator.

## Images, tables and formulas

A package carries what its chapters [show besides their text](book-text.md#images-tables-and-formulas), and its [fields](book-package.md#what-is-shown-besides-the-text) say how.

It is added when the package is written, like the translations and the [readings that describe images](formulas.md#in-the-package), and is not part of a finished chapter. So to have it in a chapter that was generated before, it is enough to generate it again, which narrates and translates nothing.

Each image is prepared once, by what is in its file and whether it is a formula, unless the person said that [it is not one](formulas.md#checking-them), and kept in the data folder, in `books/<fingerprint>/images/`:

- **Ink on a plain ground.** An image is a drawing (`drawing`) when it is a formula, when at least 20% of it is transparent, or when less than 12% of it has middle tones: a luminance between 0.2 and 0.85, seen over white. A shaded drawing has more, and counts as a photograph.
- **Margins.** A drawing loses the margins where nothing can be seen over white. Without that, a formula that was drawn in the middle of an empty column would be as wide as the column.
- **Turned photographs.** A JPEG whose Exif data says that it has to be turned or mirrored is carried already upright, and says it no more. So `width` and `height` are those of what is seen, and a reader has nothing to turn.
- **Size.** One that is longer than 4,096 pixels on a side is made smaller.
- **Everything else** is carried byte by byte. What was turned, trimmed or made smaller is written again: as JPEG when it is an opaque photograph, and as PNG, without any loss, when it is transparent or a drawing. An opaque drawing that was a JPEG already is written in both, and the smaller one stays: its JPEG keeps the color of every pixel and a quality at which no loss can be seen. Of a GIF that moves only the first picture counts.

`pixelsPerEm` is an assumption about the Book, since no file says it. There are two ways to estimate it, and neither gives less than 16:

- the median height of all the images inside its sentences divided by 1.2, which is how tall books usually show them
- the median width of the formulas that stand alone, with their margins, divided by 24, which is about how many em wide a column is

With only one kind of image, it is the one that can be worked out. With both, it is the one from the heights, unless one is over twice the other and more formulas stand alone than there are images inside sentences: then it is the one from the widths. Without that, a single logo in a sentence of the copyright page would decide the size of every formula. In a Book whose lone formulas have no margins around them, that can choose the wrong one, and show its formulas too large.

It comes from the whole Book, so it does not depend on which chapters are generated, and an image that was made smaller has its own in proportion.

An image is used once in each chapter however many times it is there, and is not shared between chapters, so that each one can be deleted and measured alone.

These are left out, with their caption, and never stop a chapter:

- an image that is not in the EPUB, is blank, is not JPEG, PNG, GIF or WebP, or that `ffmpeg` cannot open, such as a damaged one or a WebP that moves. One that is cut short and still opens is carried as it is. What is on the web is never downloaded
- one of over 20 MB, over 50 million pixels or over 20,000 pixels on a side
- one that would take the images of the package over 500 MB
- an SVG drawing, and a formula written as text that [cannot be a line](book-text.md#images-tables-and-formulas)
- the caption of a figure that [shows nothing to go with it](book-text.md#images-tables-and-formulas), such as one that only has text

They are in the report. They do not count as something left to do, because another run would leave them out too.

An image is also left out when what fails is `ffmpeg` and not the image: something stopped it, it took over 60 seconds, it could not start, or it could not write what it had read. The report says which, and that does count as something left to do. Nothing of it is kept, so the next run tries again.

## Translating

A language model translates every sentence of the chapters as it is used in the Book, and gives each word that carries meaning its meaning in that sentence and its pronunciation in the International Phonetic Alphabet. An expression, such as "give up", has one meaning for all its words, also when they are apart. Words with no meaning of their own where they are, such as articles, have none.

For a Book whose language is plain `en`, the pronunciation is General American, whatever the accent of the Narrator. With a country, such as `en-GB`, the model is only told that language.

The model is Claude Sonnet, asked through Claude Code (`claude -p`) with the subscription of whoever runs the command ([ADR 0004](../adr/0004-language-model-through-claude-code.md)). No API key reaches it, and it does not start unless Claude Code is signed in with a subscription and holds no key. Before sending anything it says that the text of the chapters goes to Anthropic, that this uses the plan's limit, and that it costs money if the account has usage credits turned on.

The sentences are sent in batches of about 300 words of one chapter, with the Book's title and authors and the chapter's title. A sentence also comes with the three before it, unless the previous one is in the same request. Each answer is checked against its sentence before it is kept: a meaning is only taken for words that are in the sentence, each word once. A sentence whose answer does not fit, or that leaves a word that carries meaning without one, is asked for again, up to three times in all. Which words may have none is only known for English. Some of them, such as "have", "do", "will", "it" and "there", have a meaning in some sentences and not in others, so when the model leaves out one that has it, nothing notices.

A request that gets no answer that can be used, such as one that the model's safeguards refuse, is not repeated as it was. It is split in halves, down to the sentence that causes it, which is left without translation and is not given as context to those that follow. A batch takes at most ten requests, counting those that ask again. What is left then keeps what it got, and the next batch follows. Sentences that did not have their turn by then are asked for in the next run.

That a sentence had its turn and got no translation is kept too. In the next run, each chapter asks first for the sentences that never had their turn, and then, in batches of their own, for those that an earlier run asked for and did not complete. So what is always refused never keeps the others from their turn.

Translating stops for the rest of the run, and everything else goes on without it, when:

- the plan's limit is reached
- Claude Code is not signed in any more
- another model than the one asked for answers, and nothing of that answer is kept
- twenty requests in a row, in one chapter or in several, give no translation that can be used. One with words still missing counts as one that can be used. Requests for sentences that an earlier run already asked for are counted apart, and twenty of those only end the asking for such sentences
- a translation cannot be saved, for anything but a full disk, which [ends the run](#when-something-fails)
- two requests in a row fail for any other reason

After the first of those other failures, such as no network, no answer in 10 minutes or one that cannot be read, only the translating of that chapter ends, and the next chapter tries again. Any answer starts that count again. It may pass, so one cut does not leave the rest of the night without translations, while asking again after the plan's limit could use up another period of it with nobody watching.

None of these affects the voice. The chapters without all their translations are packaged as they are, and can be read and heard. Running the same command again asks only for those, and adds them without narrating anything. A run that asks for every sentence and ends with none translated also says so as a failure.

Each sentence is saved after every answer, with how many it took, so what is finished is not asked for twice and what is not goes on with the tries it had left. A request with no answer does not count as a try. A run where everything was already translated asks nothing. At the end it lists the sentences that are not fully translated, with the words that have no meaning, and only the start when it is very long. Those of the chapters that translating did not get through are not listed one by one. Those without any translation are asked for again in the next run.

## When it cannot start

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
| Something is left to translate, and Claude Code is not installed or is not on a subscription | that, and how to sign in |
| The output is a folder | that, and its full path |
| `ffmpeg`, which writes the audio, is missing or cannot write Opus | that, or what it complained about, before anything is said |
| There are images to prepare, and `ffmpeg` cannot read one of their formats, or cannot write PNG or JPEG | that, and what it complained about |
| There is no room on the disk for what is left: 45 kB for each word to say in the data folder, and 4 kB for each word of these chapters, with their images, where the package goes, added up when both are on the same disk. The images to prepare count in the data folder too | about how much it needs, where, and how much is free |

## When something goes wrong later

| Situation | What it says | What it does |
|---|---|---|
| A model stops or gives an answer that makes no sense, or the voice or the transcriber cannot say or hear a sentence | what happened, with how the sentence starts when it could not be said, or where to read it | goes on with the next chapter |
| `ffmpeg` fails | that, and what it complained about | goes on with the next chapter |
| `ffmpeg` is stopped, takes too long or fails while it prepares an image, and nothing says that the image is damaged | that, in the report | leaves that image out, and goes on |
| The plan's limit is reached | when it renews, as Claude Code says it | goes on without translating |
| Claude Code is not signed in any more, or another model answers | that | goes on without translating |
| The language model fails in any other way | what it said | goes on with the next chapter, translating it too, and without translating after the second time in a row |
| A translation cannot be saved | that | goes on without translating |
| The disk is full, or the package or `narration.json` cannot be written or read | that | reports, and ends |

It exits with the same codes as inspecting. It is 1 when the run ended early, when any chapter waits for its formulas to be checked, when any chapter failed, also one that stays as an earlier run made it, when translating stopped for good, when sentences did not have their turn to be translated, or when an image was left out that another run could prepare. It is 0 when all that is left are passages to listen to, sentences that the aligner could not work with, some sentences that the model did not translate when it was asked, and images that cannot be shown.
