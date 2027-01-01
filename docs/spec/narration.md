# Narration

A Book is read aloud by a speech model on the laptop, [ZONOS3-Mini](../adr/0007-narrate-with-zonos3-mini.md). One Narrator reads everything, dialogue included. Only books in English can be narrated for now.

## Setting up

`setup` gets the voice model, the transcriber that [checks what it says](#checking-what-was-said) and the aligner that [places each word](#placing-the-words), from where they are published, and builds the programs that run them. It is done once, and keeps everything in the data folder. The transcriber is [Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3), run by [audio.cpp](https://github.com/0xShug0/audio.cpp). The aligner is [FuseAlign multilingual v2](https://huggingface.co/Zyphra/zyphra-fusealign-v2), run by [its own program](https://github.com/Zyphra/fusealign-multilingual).

- It downloads about 2.5 GB: the voice model, its small decoder, the codes of its English voices, the transcriber (0.9 GB) and the aligner (0.5 GB). `--full-decoder` adds the full decoder, another 2.2 GB.
- It then gets the source of the three programs and builds them, which takes several minutes. That needs `git`, a C++ compiler, Rust's `cargo` 1.88 or later, `cmake` (or [uv](https://docs.astral.sh/uv), which provides it) and `ffmpeg`. It names everything that is missing, or too old in the case of `cargo`, before it downloads anything.
- Every file is checked against its size and its SHA-256, so a later run says whether they are still whole and gets again only what is not. The exception is a damaged full decoder: without `--full-decoder` it is not downloaded again, and `setup` finishes the rest, says so and gives the command that gets it. A download that was interrupted continues where it stopped.
- The versions of the models and of the sources are fixed, so the same command always gets the same voice.

## Choosing the Narrator

`narrator <book.epub>` chooses the voice of one Book, which has to be [inspected](inspect.md) first.

It makes a sample of about 30 seconds from the start of a chapter (going on into the next ones when it is too short) with each of the suggested voices, as an MP3 file with its text beside it in a `.txt`, in the Book's folder of the data folder. In a terminal it then asks which one reads the Book, and cancelling changes nothing. Without a terminal it makes the samples, says how to choose with `--choose`, and leaves the Narrator as it was.

| Voice | Suggested for |
|---|---|
| Savannah, American woman | nonfiction |
| Rupert, British man | novels |
| Thaddeus, announcer, man | novels |

The other voices of the model are Cillian, Imogen, Jett, Morgana, Sakura, Willow and Wyatt.

- `--voices rupert,imogen` says whose samples to make.
- `--chapter 3` reads the samples from that chapter. By default, the first.
- `--choose rupert` keeps a Narrator without making samples.
- `--decoder full` chooses the full decoder for the Book, which is slightly clearer and about three times slower. Without it, the Book keeps the decoder it already had, or gets `small` when none was chosen.
- `--language` is needed when the file does not say the language of the Book.

It refuses a voice that the model does not have, and lists those there are, and a chapter that the Book does not have, and says how many it has. Before it makes any sample it also checks that the language can be narrated, that the voice is set up and that `ffmpeg` can write MP3.

The Narrator is kept in `narration.json`, in the Book's folder, with who read each chapter that was generated. When that file cannot be read, `narrator` and `generate` say where it is and do not replace it.

## Passages

Each sentence is a passage: the model says it on its own, [with its formulas in words](formulas.md#where-a-formula-is-said). So where every sentence starts and ends is known exactly, and only its words have to be [looked for](#placing-the-words).

- The silence that the model leaves around a passage is cut, and a pause follows: 0.3 seconds, or 0.6 after the last sentence of a paragraph, heading and so on.
- A sentence of more than 1,000 characters is said in pieces, because the model stops after a bit over two minutes. It is cut after punctuation, or else between words, and the pieces are joined without the silence around them. It is still one passage. A piece that reaches that limit anyway, such as a long list of numbers, is said again in halves. When one of 100 characters or fewer still reaches it, the voice could not say the sentence: nothing of it is kept, and it is said again with another seed, up to 3 tries in all. When none works, `narrator` stops, and `generate` [fails that chapter](generate.md#when-something-fails), saying how the sentence starts. Any other failure of the model does the same at once, without trying again.
- The characters U+E000 to U+E00A are orders for the model's server, so those that a Book has are said as a space. The text of the Book does not change.
- Every passage is levelled to -20 LUFS.
- What the model said is kept in the data folder, named after the text, the voice, the decoder, the seed and the version of the model. So nothing is said twice: stopping and running the same command again continues where it left off, and a sample is reused by the chapter it comes from. They are WAV files, which take about 320 MB for each hour of audio.

## Checking what was said

The voice sometimes adds, drops or changes words. So when a chapter is generated, every passage is transcribed and compared with its text. Samples for choosing the Narrator are not checked.

- When the two differ, the sentence is said again with another seed, up to 3 times in all. The take with the fewest wrong words is kept, the first of them when they are even.
- A try in which the voice [could not say the sentence](#passages) counts as one of the 3, and the sentence as said again.
- A passage that still differs after 3 tries does not fail the chapter. It goes on the list of passages to listen to.
- A transcriber that stops, answers something else or takes more than 5 minutes over a sentence, [fails the chapter](generate.md#when-something-fails). What was done is kept.
- What was heard is kept beside the passage, so running again neither says nor transcribes anything twice, except the tries that could not be said, which left nothing to keep.

### What does not count as a difference

The transcriber spells what it hears in its own way, so a word only differs when it could not be that way of writing the same sounds. These are the same, and [the test cases](cases/heard.json) show each:

- Capitals, punctuation, hyphens and accents.
- Words written together or apart, such as "sixpence" and "six pence".
- Numbers in digits or in words: years and other numbers said in two parts, such as "ten sixty-six", "seven forty-seven" and "twenty-five hundred", decades, ordinals, decimals, money, percentages, and digits one by one, with "oh" for a zero.
- Fractions, such as "½", "1 1/2" and "one and a half", which is also "1.5".
- Ranges, such as "1914–1918", with "to" or with nothing between the numbers.
- Times, such as "10:00" and "ten o'clock", or "7:30" and "half past seven". A transcriber may also write "eleven o'clock" as "11", but a written "11" is not said with "o'clock".
- A day beside its month said as an ordinal: "4 July" and "the fourth of July". Any other number is not.
- Roman numerals of two letters or more, up to 89. One letter, I, V or X, is a number only after another word with a capital: "Henry V" is "Henry the fifth", and "World War I" is also "World War One", as after "Chapter", "Part" and the like.
- The symbols `= + × ÷ − % & ° < > ≤ ≥ √ #`, a minus sign before a number, which may be "minus" or "negative", and the words that say them.
- Contractions and the words they stand for, "lookin'", "'em", "dunno" and "rock 'n' roll", and abbreviations such as "Mr.", "Capt.", "e.g.", "&c.", "No. 5", "p. 5", "lb." and "km".
- British and American spellings, such as "cheque" and "check" or "learnt" and "learned", older ones such as "shewed", "waggon" and "hallo", and a list of words that sound alike, such as "read" and "red".
- A list of names that sound alike, such as "Sean" and "Shawn".
- A name spelled another way: a letter in four apart, going by how it sounds, and none when it has fewer than five. An "s", "n", "ns" or "a" more or less at the end is never forgiven, nor "ian" in place of "a", since they make another word: "Germans" and "German", "American" and "America", "Robert" and "Roberta".

A name is a word with a capital that is not a common word such as "The". A title has more than two words, without counting "Mr.", "Doctor" and the like, and all of them have a capital, except articles, prepositions and conjunctions. In a title, or opening a sentence or a quotation, any word has a capital, so there it is only a name when the whole Book, and not only the chapters being generated, uses it as one: with a capital in the middle of a sentence, and never without it there. Words in titles or all in capitals do not count for this.

These are the same and still count as a difference, so the sentence is said again:

- Roman numerals from 90, or with C, D or M.
- A date with its parts in another order, such as "the fourth of July" and "July 4".
- "½ million" and "half a million", and "$1.50" and "a dollar fifty".
- A small raised number and its name, such as "x²" and "x squared", outside the reading of a formula.

Any other word that is added, left out or changed is a difference.

### In the reading of a formula

A transcriber may write a formula where the voice read it in words. So inside a [reading](formulas.md), and nowhere else, these are also the same. In the cases, `readings` has them, with each reading between ⟦ and ⟧:

- Powers in any way of writing them, such as "x²", "x^2" and "x squared", or "x⁵" and "x to the fifth".
- `/` and "over" or "divided by", `*` or `·` and "times", and a minus sign, such as the one of "n-1", "2^-k" or "x = -y", and "minus". When nothing separates the two terms around it, one of them is a single letter or a number.
- Greek letters and their names, and the signs `∞ ± ≈ ≠` and the words that say them.
- A letter and a word that sounds like its name, such as "C" and "see", or "r" and "are".

A sign that was heard and is not in the reading is always a difference, since a wrong sign is the mistake that matters most in a formula: between two of its words, joined to them or apart, such as "x-y", "x - y" or "2/3" for "x y" or "two three", and just before the first one, such as "-x" for "x". So a reading that was said well and written with a hyphen is said again. Only a hyphen that the reading has too, as in "n-dimensional", is not a sign.

## Placing the words

The voice does not say when it says each word. So once all the sentences of a chapter are said and checked, the aligner listens to each one, knowing its text, and finds where each word starts and ends. Samples for choosing the Narrator are not aligned.

- It is given each [word](book-package.md#a-chapter) with the signs that touch it, such as "dear!”". What is written together and holds several words, such as "down—down", is cut where each one starts.
- The start and the end of a sentence are those of its passage, whatever the aligner says.
- A word that the aligner does not find has no start or end. Its place is never guessed from the words around it. The aligner seldom notices that a word was not said, so a word with a place may still be one that the voice left out: [checking](#checking-what-was-said) is what finds those.
- Two words that share up to 50 ms meet in the middle. When they share more, or the second starts before the first, one of them is wrong and neither keeps its place. A word up to 50 ms outside its sentence is brought inside, and one further out has no place. Nor has one shorter than 2 ms, or a pair where meeting in the middle would leave one that short.
- A sentence that the aligner cannot work with leaves its words without a place, and the run goes on. An aligner that stops, answers something else, or takes more than 20 times what it listens to plus 5 minutes, [fails the chapter](generate.md#when-something-fails). What was done is kept.
- The voice and the transcriber are closed while it works, and start again for the next chapter, so that they are never all in memory. The audio of the chapter is, at about 320 MB for each hour.
- What it found is kept in the data folder, named after the sound, the words and the version of the aligner, and saved every 30 sentences. So running again looks only for what is missing and for the sentences it could not work with.
- Why it could not work with a sentence is kept in `aligner.log`, in its folder, until another run aligns something.
- The audio it is given is in a folder of its own, which each run removes when it ends. What a run that was killed left there is removed by the next one that aligns something, and a run still going keeps its own.
