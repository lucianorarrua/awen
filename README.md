# awen

An audiobook reader for language learners: read and listen at the same time.

> *Awen*: Welsh for "poetic inspiration", the gift said to be received by the bards.

## The reader

The Android app lives in [`apps/android/`](apps/android). It imports Book Packages into a Library, where a chapter or a whole Book can be deleted, and plays their chapters, also with the screen locked. The page follows the voice sentence by sentence, with the images and tables of the Book. A touch translates a word or a sentence, and words can be saved. Speed, a sleep timer, the size of the text, the theme and the look of each Book can be chosen. [`docs/spec/`](docs/spec) describes what it does.

### Build it on Linux

You need JDK 17 and the Android SDK. For the SDK, download the [command-line tools](https://developer.android.com/studio#command-line-tools-only) and unzip them so that `$ANDROID_HOME/cmdline-tools/latest/bin` exists. Then:

```sh
export ANDROID_HOME="$HOME/Android/Sdk"
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH"
for package in platform-tools platforms/android-37.2 build-tools/36.0.0; do
  android --sdk="$ANDROID_HOME" sdk install "$package"
done

cd apps/android
./gradlew :app:assembleDebug
```

The APK is `apps/android/app/build/outputs/apk/debug/app-debug.apk`.

### Install it

It needs Android 12 or later. Turn on USB debugging in the phone's developer options, connect the phone and run, from `apps/android/`:

```sh
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Without a cable, copy the APK to the phone and open it there. Android asks for permission to install apps from that source.

Each computer signs the APK with its own key, so an APK built elsewhere installs only after uninstalling the previous one, which deletes the Library, the positions and the Saved Words.

### Check it

```sh
./gradlew :core:test :app:testDebugUnitTest :app:lintDebug
```

To try playback on an emulator, with the screen locked, a call, a restart and so on:

```sh
apps/android/scripts/device walkthrough   # run from the repo root; --help lists every command
```

It starts the emulator, creates it if needed, and leaves screenshots and a log in the main checkout's `.ignore/evidence/<branch>/`, even when run from a worktree. Stop the emulator afterwards with `apps/android/scripts/device stop`. The emulator needs KVM and two more SDK packages, and the test package needs [ffmpeg](https://ffmpeg.org) with Opus (`libopus`). The script says so at the start if something is missing.

## Preparing a book

The pipeline runs on a laptop with [Node](https://nodejs.org) 24.12 or later, [pnpm](https://pnpm.io) and [ffmpeg](https://ffmpeg.org) with Opus (`libopus`), as most systems package it.

```sh
pnpm --dir apps/pipeline install
node apps/pipeline/src/cli.ts inspect book.epub
```

This shows the sections of a book and lets you choose which to narrate. What it keeps goes to `~/.local/share/awen`, or to the folder in `AWEN_DATA_DIR`. [What it does in detail](docs/spec/inspect.md).

The voice is [ZONOS3-Mini](https://huggingface.co/Zyphra/ZONOS3-Mini), which runs on the laptop with no graphics card. [Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) checks what it says, and passages that do not match the text are said again. [FuseAlign](https://huggingface.co/Zyphra/zyphra-fusealign-v2) finds where each word is said. Set them up once, which downloads about 2.5 GB and builds the programs that run them. It needs `git`, a C++ compiler, [Rust](https://rustup.rs) and `cmake` or [uv](https://docs.astral.sh/uv):

```sh
node apps/pipeline/src/cli.ts setup
```

Then hear a few voices read your book, and choose its Narrator:

```sh
node apps/pipeline/src/cli.ts narrator book.epub
```

If the book has formulas, check how they are read aloud. A language model proposes it, and nothing is read until you accept it:

```sh
node apps/pipeline/src/cli.ts formulas book.epub
```

This needs [Claude Code](https://claude.com/claude-code) signed in with a Claude subscription: the formulas, their images and the sentences around them are sent to Anthropic, and it uses your plan's limit. [What it does in detail](docs/spec/formulas.md). Then generate the chapters:

```sh
node apps/pipeline/src/cli.ts generate book.epub --translate-to es
```

This lets you choose chapters, translates and narrates them, and writes them to a `.awen` file in the current folder. The translations need [Claude Code](https://claude.com/claude-code) signed in with a Claude subscription: the text of those chapters is sent to Anthropic, and it uses your plan's limit. It says first about how long it will take, which can be longer than listening to it: a 15 minute chapter took about half an hour with other programs running. [What it does in detail](docs/spec/generate.md), [how it is narrated](docs/spec/narration.md), and [what is in the file](docs/spec/book-package.md).

Try one chapter first: at the end it says what is worth listening to, and how many requests and tokens the translation took. To prepare a whole book, leave it running at night:

```sh
node apps/pipeline/src/cli.ts generate book.epub --translate-to es --chapters all
```

Each chapter goes into the `.awen` file as soon as it is done. A chapter that fails does not stop the rest, and neither does reaching your plan's limit, after which chapters are made without translations. At the end it says what was made, what failed and what is worth listening to. After a restart or an interruption, run the same command again from the same folder and it continues where it was.

It does not keep the laptop awake. On Linux with systemd, put `systemd-inhibit --what=idle:sleep:handle-lid-switch` before the command, and on a Mac, `caffeinate -i`, with the lid open. If the laptop sleeps anyway, the run goes on when it wakes up. A cut in the network, also from sleeping, can leave the chapter that was being translated without all its translations, and the rest too if it lasts. The same command adds them, without narrating anything again.

To check a change, run `pnpm typecheck` and `pnpm test` inside `apps/pipeline/`. When the format of the file changes on purpose, `pnpm sample` updates the shared sample.

## License

[AGPL-3.0](LICENSE). Files copied from other projects keep their own license: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
