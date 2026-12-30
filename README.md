# awen

An audiobook reader for language learners: read and listen at the same time.

> *Awen*: Welsh for "poetic inspiration", the gift said to be received by the bards.

## The reader

The Android app lives in [`reader/`](reader). For now it plays one audio file and keeps going with the screen locked. [`docs/spec/`](docs/spec) describes what it does.

### Build it on Linux

You need JDK 17 and the Android SDK. For the SDK, download the [command-line tools](https://developer.android.com/studio#command-line-tools-only) and unzip them so that `$ANDROID_HOME/cmdline-tools/latest/bin` exists. Then:

```sh
export ANDROID_HOME="$HOME/Android/Sdk"
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH"
for package in platform-tools platforms/android-37.2 build-tools/36.0.0; do
  android --sdk="$ANDROID_HOME" sdk install "$package"
done

cd reader
./gradlew :app:assembleDebug
```

The APK is `reader/app/build/outputs/apk/debug/app-debug.apk`.

### Install it

It needs Android 12 or later. Turn on USB debugging in the phone's developer options, connect the phone and run, from `reader/`:

```sh
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Without a cable, copy the APK to the phone and open it there. Android asks for permission to install apps from that source.

Each computer signs the APK with its own key, so an APK built elsewhere installs only after uninstalling the previous one, which forgets the position.

### Check it

```sh
./gradlew :core:test :app:lintDebug
```

## License

[AGPL-3.0](LICENSE). Files copied from other projects keep their own license: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
