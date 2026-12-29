# The reader is a native Android app

The reader is written in Kotlin with Jetpack Compose and Media3, and installed from an APK. The only target today is Android, so a cross-platform framework has no second platform to share code with, while audio that survives a locked screen and long pauses is the part that most needs direct control.

## Considered Options

- **Installable web app.** Less work, but Chrome's audio service stops counting as foreground once paused, and clearing the browser's site data deletes the books.
- **React Native with Expo.** Keeps an easier route to iPhone, but its audio library wraps Media3 and adds its own open bugs. Research found no support in it for resuming after Android stops the service.

## Consequences

- An iPhone version would be a second native app, built from the specification rather than from shared code. The specification therefore has to stay complete, current and free of Android detail.
- None of this has been tried on a phone. The first thing built is a minimal player that checks a locked screen and pauses of 1, 10 and 60 minutes.

Evidence: [web app](../research/pwa-audio-client.md), [React Native](../research/react-native-vs-native-android.md).
