# Narration

A Book is read aloud by a speech model on the laptop, [ZONOS3-Mini](../adr/0007-narrate-with-zonos3-mini.md). One Narrator reads everything, dialogue included. Only books in English can be narrated for now.

## Setting up

`setup` gets the model from where its authors publish it and builds the program that runs it. It is done once, and keeps everything in the data folder.

- It downloads about 1.1 GB: the model, its small decoder and the codes of its English voices. `--full-decoder` adds the full decoder, another 2.2 GB.
- It then gets the source of the model's server and builds it, which takes several minutes. That needs `git`, a C++ compiler, Rust's `cargo`, `cmake` (or [uv](https://docs.astral.sh/uv), which provides it) and `ffmpeg`. It names everything that is missing before it downloads anything.
- Every file is checked against its size and its SHA-256, so a later run says whether they are still whole and gets again only what is not. A download that was interrupted continues where it stopped.
- The versions of the model and of the source are fixed, so the same command always gets the same voice.

## Choosing the Narrator

`narrator <book.epub>` chooses the voice of one Book, which has to be [inspected](inspect.md) first.

It makes a sample of about 30 seconds from the start of a chapter (going on into the next ones when it is too short) with each of the suggested voices, as an MP3 file with its text beside it in a `.txt`, in the Book's folder of the data folder. In a terminal it then asks which one reads the Book, and cancelling changes nothing.

| Voice | Suggested for |
|---|---|
| Savannah, American woman | nonfiction |
| Rupert, British man | novels |
| Thaddeus, announcer, man | novels |

The other voices of the model are Cillian, Imogen, Jett, Morgana, Sakura, Willow and Wyatt.

- `--voices rupert,imogen` says whose samples to make.
- `--chapter 3` reads the samples from that chapter. By default, the first.
- `--choose rupert` keeps a Narrator without making samples.
- `--decoder full` chooses the full decoder for the Book, which is slightly clearer and about three times slower. By default it is `small`.
- `--language` is needed when the file does not say the language of the Book.

## Passages

Each sentence is a passage: the model says it on its own. So where every sentence starts and ends is known, and where each word is said is not.

- The silence that the model leaves around a passage is cut, and a pause follows: 0.3 seconds, or 0.6 after the last sentence of a paragraph, heading and so on.
- Every passage is levelled to -20 LUFS.
- What the model said is kept in the data folder, named after the text, the voice, the decoder, the seed and the version of the model. So nothing is said twice: stopping and running the same command again continues where it left off, and a sample is reused by the chapter it comes from.
