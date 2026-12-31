# Narration

A Book is read aloud by a speech model on the laptop, [ZONOS3-Mini](../adr/0007-narrate-with-zonos3-mini.md). One Narrator reads everything, dialogue included. Only books in English can be narrated for now.

## Setting up

`setup` gets the voice model, and the transcriber that [checks what it says](#checking-what-was-said), from where they are published, and builds the programs that run them. It is done once, and keeps everything in the data folder. The transcriber is [Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3), run by [audio.cpp](https://github.com/0xShug0/audio.cpp).

- It downloads about 2 GB: the voice model, its small decoder, the codes of its English voices and the transcriber (0.9 GB). `--full-decoder` adds the full decoder, another 2.2 GB.
- It then gets the source of the two servers and builds them, which takes several minutes. That needs `git`, a C++ compiler, Rust's `cargo` 1.88 or later, `cmake` (or [uv](https://docs.astral.sh/uv), which provides it) and `ffmpeg`. It names everything that is missing, or too old in the case of `cargo`, before it downloads anything.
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

It refuses a voice that the model does not have, and lists those there are, and a chapter that the Book does not have, and says how many it has. Before it makes any sample it also checks that the language can be narrated, that the voice is set up and that `ffmpeg` is there.

The Narrator is kept in `narration.json`, in the Book's folder, with who read each chapter that was generated. When that file cannot be read, `narrator` and `generate` say where it is and do not replace it.

## Passages

Each sentence is a passage: the model says it on its own. So where every sentence starts and ends is known, and where each word is said is not.

- The silence that the model leaves around a passage is cut, and a pause follows: 0.3 seconds, or 0.6 after the last sentence of a paragraph, heading and so on.
- A sentence of more than 1,000 characters is said in pieces, because the model stops after a bit over two minutes. It is cut after punctuation, or else between words, and the pieces are joined without the silence around them. It is still one passage. A piece that reaches that limit anyway, such as a long list of numbers, is said again in halves. When one of 100 characters or fewer still reaches it, `narrator` or `generate` stops and says so, and nothing of the sentence is kept.
- The characters U+E000 to U+E00A are orders for the model's server, so those that a Book has are said as a space. The text of the Book does not change.
- Every passage is levelled to -20 LUFS.
- What the model said is kept in the data folder, named after the text, the voice, the decoder, the seed and the version of the model. So nothing is said twice: stopping and running the same command again continues where it left off, and a sample is reused by the chapter it comes from. They are WAV files, which take about 320 MB for each hour of audio.

## Checking what was said

The voice sometimes adds, drops or changes words. So when a chapter is generated, every passage is transcribed and compared with its text. Samples for choosing the Narrator are not checked.

- When the two differ, the sentence is said again with another seed, up to 3 times in all. The take with the fewest wrong words is kept, the first of them when they are even.
- A passage that still differs after 3 tries does not stop the run. It goes on the list of passages to listen to.
- What was heard is kept beside the passage, so running again neither says nor transcribes anything twice.

### What does not count as a difference

The transcriber spells what it hears in its own way, so a word only differs when it could not be that way of writing the same sounds. These are the same, and [the test cases](cases/heard.json) show each:

- Capitals, punctuation, hyphens and accents.
- Words written together or apart, such as "sixpence" and "six pence".
- Numbers in digits or in words, including years, decades, ordinals, decimals, fractions, money, percentages, times such as "10:00" and Roman numerals of two letters or more.
- The symbols `= + × ÷ − % & ° < > ≤ ≥ √ #`, a minus sign before a number, and the words that say them.
- Contractions and the words they stand for, and abbreviations such as "Mr.", "e.g.", "No. 5" and "km".
- British and American spellings, and a list of words that sound alike, such as "read" and "red".
- A name spelled another way: a letter in four apart, going by how it sounds, and none when it has fewer than five. A name is a word with a capital that does not open the sentence or a quotation, is not a common word such as "The", and is not in a title, where every word has one.

Any other word that is added, left out or changed is a difference.
