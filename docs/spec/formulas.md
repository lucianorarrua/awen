# Reading formulas aloud

`formulas <book.epub>` proposes how the formulas of some chapters are read aloud, and lets a person check and change each one. Nothing that they have not accepted is ever said. The Book has to be [inspected](inspect.md) first.

A sentence with a formula then has two forms. The one that is written is on screen, is translated and is in the [Book Package](book-package.md). The one that is said has the readings in place of the formulas, and is only given to the voice, to the transcriber that checks it and to the aligner. Nobody sees it.

## Which formulas

- **Images** that are [a formula](book-text.md#images-tables-and-formulas). One that [cannot be shown](generate.md#images-tables-and-formulas), such as a blank one, is not read.
- **Formulas written as text** (`math`), when they can be a line. Any other is not shown, so it is not read.
- **Pieces of a sentence with something raised or lowered**, such as x<sup>2</sup>. A piece is what is between two spaces or long dashes, without the punctuation around it. One with a bracket whose pair is outside goes on until it, so "f(x<sub>1</sub>, x<sub>2</sub>)" is one. One of over 300 characters is left as it is written.

What is in tables and captions is not read. Nor are these raised pieces: the number, letter or sign of a note, after a word or punctuation, and a number or sign on its own; the end of an ordinal, such as 2<sup>nd</sup>; the end of an abbreviation or a name, such as M<sup>rs</sup> or M<sup>c</sup>; and the sign of a trademark. "In" is a word like any other, except after a number, where it is a unit, as in "5 in<sup>2</sup>". A formula with nothing raised or lowered, such as "a + b = c", is read like any other text, and so is one that uses the characters for raised digits, such as "x²".

A formula is known by what it is: the bytes of its image, or its text with what is raised and lowered in it. So it is checked once in each Book, and it is read the same way everywhere.

## What is proposed

A language model proposes a reading for each formula that was not asked before, in the chapters that are chosen with `--chapters`, as in [generating](generate.md#choosing-chapters). It is asked in the same way as for [translations](generate.md#translating), with the same conditions, and is told the same about the subscription. Before looking at any image it checks that Claude Code can be asked and, before sending anything, that the page can be written. Then it says that the formulas, their images and the sentences around them go to Anthropic, and how many formulas it asks for.

- A request has up to 20 images and 40 formulas of one chapter, with the titles of the Book and the chapter, and up to 600 characters of its sentence and of the next one on each side.
- An image goes as a PNG on white, without its margins and up to 1,568 pixels long. Only those to ask for are prepared, and in a terminal it shows how many are done.
- A reading can only have letters, spaces, commas, apostrophes and hyphens, and up to 60 words. Any other answer is asked for once more, and after that the formula is left without a reading.
- A request with nothing that can be used is split in halves, down to the formula that causes it. After 12 in a row like that, in one chapter or in several, it stops as in any other failure, if there is something left to ask.
- Each answer is kept as soon as it comes. When the plan's limit is reached, or anything else fails, it stops asking and says so, and the chapters whose formulas were all answered can still be checked. It says how many formulas are left. Those did not get an answer, so they do not count as formulas without a reading, and cannot be accepted. The same command goes on from there.

A reading of more than 25 words, which takes about nine seconds, is hard to follow by ear. For those, and for formulas without a reading, what is proposed is to say "see the formula on screen". When the model says that something is not a formula, what is proposed is to say nothing for it.

## Checking them

The command writes `formulas.html` in the Book's folder of the data folder, and says where it is. It shows each formula as it is in the Book, or its image as it was just sent, with a number, its sentence and what would be heard, or that it was not asked for yet. An image is there once: in later chapters the page says where it was. The page opens nothing else and runs nothing.

In a terminal it then goes chapter by chapter. It lists what would be heard for each formula, those without a reading first. Enter accepts the whole chapter. The number of a formula changes that one:

- to say its reading
- to say another that the person writes, which has to be words too, and is said however long it is
- to say "see the formula on screen"
- to say nothing, because it is not a formula. A piece of text is then read as it is written, and an image is [packaged as any other image](#in-the-package). Its reading is kept, in case the person changes it back

What is changed is kept at once, and what is accepted as soon as its chapter is. Escape leaves, and the chapters that were not accepted still wait. Running the command again shows what was decided, and lets the person change it.

Without a terminal it writes the page, accepts nothing and says how to go on. There is no option to accept without looking.

What was decided is in `formulas.json`, in the Book's folder. When that file cannot be read, `formulas` and `generate` say where it is and do not replace it.

When the chapters have no formulas, it says so, and asks for nothing and writes nothing.

## Where a formula is said

- One inside a sentence is said where it is. One that is in the middle of a word is said after it.
- One between two paragraphs is said at the end of the sentence before it, after a comma when that sentence does not end in a pause. When nothing comes before it in the chapter, it is said before the first sentence.
- Several "see the formula on screen" in a row are said once.

Each sentence is still one [passage](narration.md#passages), and its start and end include the formulas that are said with it. So the sentence before a formula stays as the one being read while the formula is said, and its audio includes it. [The page follows the formula](playback.md#images-tables-and-formulas) then. In a sentence, the first [word](book-package.md#a-chapter) of a formula takes the time of the whole reading, and the others in it have none. A reading that takes the place of an image has no word.

## Generating

[`generate`](generate.md) never asks about formulas, and never stops for them. A chapter with a formula that nobody decided about **waits**:

- At the start it says which chapters wait, and the command to check them. The others are generated.
- One that was finished before stays in the package as it was, with the translations that it lacked, also when the Book has another Narrator or decoder now. One that was never finished is not in it.
- The report lists them again, and the run exits with 1.

Changing how a formula is read makes the chapters that have it again. Only the sentences with that formula are said again. Until the new version is made, the one that was finished before stays in the package, also the first time that formulas are accepted, and when the run is stopped or fails: a run never takes away what could be heard. It says which those are at the start and, if any is left, in the report.

## In the package

`text`, `words` and what is shown are the same as without readings. Only this changes for the images of formulas:

- The reading that was accepted is the `description` of an image that the Book does not describe, in full also when what is said is "see the formula on screen".
- One that the person said is not a formula does not have `formula`.

## When it cannot start

It says the same as [generating](generate.md#when-it-cannot-start) about the file, the choice, the chapters, the language and Claude Code. It also ends when there are images to ask for and `ffmpeg` is missing or cannot prepare one, before asking for anything. It exits with 0 when everything was accepted or there is no terminal, with 130 when the person leaves, and with 1 otherwise, also when it could not ask for everything.
