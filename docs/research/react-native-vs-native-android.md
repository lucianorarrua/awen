# React Native (Expo) or native Kotlin for an Android-only, agent-written app?

Checked on 2026-12-29. Current stable versions: [Expo SDK 58](https://docs.expo.dev/versions/latest/) (59 is in [beta](https://expo.dev/changelog)), [React Native 0.89](https://reactnative.dev/blog), [Media3 1.11.2](https://github.com/androidx/media/releases), [AGP 9.5.3](https://developer.android.com/build/releases/gradle-plugin), [Kotlin 2.5.0](https://github.com/JetBrains/kotlin/releases).

This follows [pwa-audio-client.md](pwa-audio-client.md), which covers PWA audio, Expo basics and APK installation. Nothing was installed, built or run on a phone.

Labels:

- **Documented**: stated by vendor documentation, a company's own post, or source code.
- **Measured**: a published benchmark or a company's own figures.
- **Reported**: a bug report. Reproduction by the vendor is not implied.
- **Inference**: this document's own conclusion.

## Answer

**For an Android-only app, use Kotlin, Jetpack Compose and Media3.** React Native's main benefit is one codebase for two platforms, and this app has one platform. What remains is TypeScript, faster UI reload and an easier route to iPhone.

Audio decides it. `expo-audio` runs on Media3, so React Native does not avoid Media3's bugs. It adds a layer with its own open lock-screen bugs, and that layer lacks playback resumption, which matters after a long pause.

React Native would still work. It is the better choice if an iPhone version becomes a real plan, or if a human who reads TypeScript but not Kotlin must review every change.

## 1. Are companies leaving React Native because of AI?

**Partly true.** One company says so in detail, and a second describes the same move in its job posts. A third has reportedly announced a move, but no AI reason was found. Another large company considered the same argument in public and rejected it.

### Moving off

| Company | Evidence | Reason given | Is AI cited? |
| --- | --- | --- | --- |
| Shopify | [Engineering post](https://shopify.engineering/back-to-native), 2026-09-10 | Agents reduced the cost of building twice. Native has fewer layers between the code and the platform. | **Yes, as the main reason** |
| Coinbase | Job posts only: [retail app](https://www.coinbase.com/careers/positions/8241724?gh_jid=8241724), [Card app](https://www.coinbase.com/careers/positions/8088201?gh_jid=8088201) | "Dramatically faster, higher-quality experience" | **As the method**: "AI-assisted code generation". Not stated as the reason. |
| Discord | [Press report](https://www.invenglobal.com/articles/28182/discord-cto-confirms-the-desktop-and-mobile-apps-are-being-rebuilt-in-rust) of a CTO post on X, 2026-11-04. The original was not read. | Shared Rust code with native interfaces | Not found |
| CAM Software (small agency) | [Company post](https://www.camsoftwarellc.com/blog/moving-from-react-native-to-native), 2026-10-13 | Layouts designed for each device | Says AI is only part of the trend. Still recommends React Native to 90-95% of founders. |

Shopify's figures for its [Shop app](https://shopify.engineering/shop-app-migration) (**measured**, by Shopify):

- Android cold start fell from 4,433 to 2,233 ms.
- Android release build time fell by about 75%.
- The rebuild took 12 weeks, starting with a core group of six engineers.

Three limits on applying this here:

- Shop had not yet adopted React Native's New Architecture, so the comparison is with an older setup.
- Agents had a finished app to copy. Shopify says they were "particularly effective" in that case. This project has no code.
- Shopify says "native expertise remained essential", because generated code brought duplication, architectural drift and performance problems.

### Staying or moving on

| Company | Evidence | Reason given |
| --- | --- | --- |
| Zalando | [Engineering post](https://engineering.zalando.com/posts/2026/11/doubling-down-on-one-codebase.html), 2026-11-30. Over 90% of about 100 screens per platform migrated. | Over-the-air updates, known framework, consistency. **It rejects the AI argument:** one codebase means one implementation to review and one set of agent context. |
| Zenjob | [Guest post on Expo's blog](https://expo.dev/blog/swift-to-react-native), 2025-09-30 | Two old native codebases and too few native developers |
| Vercel (new app, not a migration) | [Engineering post](https://vercel.com/blog/how-we-built-the-v0-ios-app) | Chose React Native with Expo after weeks of experiments |

Discord also shipped the [New Architecture on iOS](https://discord.com/blog/discord-patch-notes-july-7-2026) in June 2026, months before the reported change of direction.

**Inference:** both sides argue about the cost of *two* native apps against one shared app. With only Android, native is also one codebase, so Zalando's main AI argument does not count against it. Expo's own [comparison](https://expo.dev/articles/choosing-a-mobile-stack/which-mobile-stack-for-ai-coding-agents) lists Kotlin and Compose as best for "Android-first products".

## 2. Audio

| Need | Media3 directly | `expo-audio` 58 |
| --- | --- | --- |
| Locked-screen playback | [`MediaSessionService`](https://developer.android.com/media/media3/session/background-playback) | [Supported](https://docs.expo.dev/versions/latest/sdk/audio/), with lock-screen controls enabled |
| Resuming after the service has died, or after a restart | [`onPlaybackResumption`](https://developer.android.com/media/media3/session/background-playback), which the app must implement | **Not found** in the source of 58.0.12 or 59.0.4 |
| Lock-screen controls | Built from the session automatically | Built in, with the open bugs below |
| 0.5x-1.5x with pitch kept | [Speed and pitch are separate parameters](https://developer.android.com/reference/androidx/media3/common/PlaybackParameters) | [`playbackRate` and `shouldCorrectPitch`](https://docs.expo.dev/versions/latest/sdk/audio/) |
| Sleep timer | Write it inside the service | No API found. See below. |
| Media3 version | The app chooses | Fixed at 1.9.1 in both 58.0.12 and 59.0.4 |

### Open `expo-audio` bugs on Android

- **Lock-screen session misses player events.** `expo-audio` passes only two kinds of player event to the media session. Consequences reported in [#52192](https://github.com/expo/expo/issues/52192) and its [proposed fix](https://github.com/expo/expo/pull/52193):
  - A crash when playback reaches a track added after lock-screen controls were enabled. Passing all tracks up front avoided it.
  - A missing or frozen progress bar for the first track.
  - The fix has been open since 2026-10-24. The faulty file is identical in 58.0.12 and 59.0.4.
- **Lock-screen position freezes after pause and resume**, and seeking does not correct it: [#48413](https://github.com/expo/expo/issues/48413), measured on 57.0.3. It was closed for lacking a minimal example, not because it was fixed. **Inference:** it probably has the same cause as #52192.
- **Play does nothing after a playback error** in a playlist: [#55902](https://github.com/expo/expo/issues/55902).

Two earlier concerns are resolved. Playback stopping after three minutes was [fixed](https://github.com/expo/expo/issues/38317). A report of it stopping after 10-15 minutes was [withdrawn by its author](https://github.com/expo/expo/issues/49906), whose own React component had stopped the player. The lesson still applies: Android can destroy the screen while audio plays, so the player must live outside React components.

**Sleep timer in React Native.** React Native's [Android timer code](https://github.com/react/react-native/blob/main/packages/react-native/ReactAndroid/src/main/java/com/facebook/react/modules/core/JavaTimerManager.kt) stops its timer callbacks when the app is paused, unless a background task is running. **Inference:** a plain `setTimeout` is unreliable with the screen locked. Checking the deadline on each playback status event should work, but was not tested.

### Open Media3 bugs

These affect native code directly. `expo-audio` uses the same library, so it may inherit some of them.

- **Restart after the system kills the service:** controls can be incomplete, including on Samsung phones. A maintainer has submitted a fix, but no release containing it was confirmed: [#3490](https://github.com/androidx/media/issues/3490).
- **Crashes when starting the service from media buttons**, mostly on Android 10-12: [#3283](https://github.com/androidx/media/issues/3283).
- **Slow playback with audio offload on a Pixel 9** reports wrong positions and stalls: [#3656](https://github.com/androidx/media/issues/3656). Another offload bug [keeps the phone awake while paused](https://github.com/androidx/media/issues/3493). Offload was explicitly enabled in both. **Leave it off.**
- **Out of memory on very long single files**, shown with a 64-hour M4B: [#3555](https://github.com/androidx/media/issues/3555). One file per chapter avoids it.

### Other React Native libraries

- **React Native Track Player v5** is active and includes a [native sleep timer](https://rntp.dev). Its licence, read from the [npm package](https://www.npmjs.com/package/@rntp/player), is free for personal use only and bars redistribution without permission. That is a poor fit for an open-source app. The Apache-licensed [v4](https://www.npmjs.com/package/react-native-track-player) was last released in August 2025.
- **[react-native-audio-api](https://github.com/software-mansion/react-native-audio-api)** is active and MIT-licensed, but is an audio engine modelled on Web Audio. Its suitability for long books was not evaluated.

### Existing examples

[Voice](https://github.com/PaulWoitaschek/Voice) is an actively maintained, open-source Android audiobook player in Kotlin. It uses Media3 and [implements playback resumption](https://github.com/PaulWoitaschek/Voice/blob/main/core/playback/impl/src/main/kotlin/voice/core/playback/session/LibrarySessionCallback.kt). It is GPL-3.0, so copying its code has licence consequences.

## 3. The reader screen

Both can do it. This does not decide the question.

| Need | Compose | React Native |
| --- | --- | --- |
| Tap a word | Convert the tap position to a character with [`getOffsetForPosition`](https://developer.android.com/reference/kotlin/androidx/compose/ui/text/TextLayoutResult), then find the word with `getWordBoundary`. One handler per sentence. | [Nested `Text`](https://reactnative.dev/docs/text) with `onPress`, so one element per word |
| Highlight a sentence | Change the state of two rows | Same, if rows are memoized |
| Thousands of rows | [`LazyColumn`](https://developer.android.com/develop/ui/compose/lists), part of Compose | [FlashList](https://github.com/Shopify/flash-list) or similar |

- An open React Native issue reports that nested text on Android is [rebuilt on every render](https://github.com/react/react-native/issues/50731). **Inference:** with short, memoized sentences this should be tolerable.
- FlashList has open reports of [jumps when scrolling up after opening mid-list](https://github.com/Shopify/flash-list/issues/2526), which is how a reader resumes. Shopify limits its support to critical compatibility fixes while it [looks for a new steward](https://shopify.engineering/back-to-native). [Legend List](https://www.npmjs.com/package/@legendapp/list) is an active alternative.
- No comparable benchmark of the two on this kind of screen was found.

## 4. Working with agents

### Feedback without a person

| Check | Native | Expo |
| --- | --- | --- |
| Logic tests | JVM unit tests, no emulator | [Jest](https://docs.expo.dev/develop/unit-testing/), no emulator, native parts mocked |
| See a screen without an emulator | **Yes.** The [Android CLI](https://developer.android.com/tools/agents/android-cli) renders Compose previews to images with no device or Android Studio. [Roborazzi](https://github.com/takahirom/roborazzi) and [Paparazzi](https://github.com/cashapp/paparazzi) also do this. | No first-party equivalent found |
| Drive the running app | Android CLI, [Maestro](https://github.com/mobile-dev-inc/maestro), [mobile-mcp](https://github.com/mobile-next/mobile-mcp) | [Expo MCP](https://docs.expo.dev/eas/ai/mcp/), [agent-device](https://github.com/callstack/agent-device), Maestro, mobile-mcp |
| Vendor skills for agents | [Android skills](https://developer.android.com/tools/agents/android-skills) | [Expo skills](https://github.com/expo/skills) |
| See a UI edit in the running app | Usually a Gradle build and reinstall | **Faster:** JavaScript changes load [in seconds, without a native build](https://docs.expo.dev/guides/local-app-development/) |

- **Emulator:** Linux runs it with [KVM](https://developer.android.com/studio/run/emulator-acceleration), which is present on the development machine. Google lists [16 GB of RAM as the minimum and 32 GB as recommended](https://developer.android.com/studio/install) for Android Studio plus an emulator, so 37 GB is enough.
- **Expo does not avoid the Android toolchain.** A local build [needs the Android SDK](https://docs.expo.dev/guides/local-app-development/) and runs Gradle as well.
- **Build times:** no like-for-like figures for a small app were found.
- **Structure matters more than the framework.** Shopify found agent control of simulators [slow and brittle](https://shopify.engineering/back-to-native), even with React Native's hot reload, and moved logic out of the UI so agents can test it without a device. The same design suits this app: sentence timing, spaced repetition and import checks can be plain Kotlin.

Neither approach proves locked-screen playback on a real phone. A person must check that.

### How well do models write each one?

**No measured comparison was found.** The two benchmarks below use different tasks and scoring, so their numbers must not be compared.

| Benchmark | Result | Limits |
| --- | --- | --- |
| [Android Bench 2.0](https://developer.android.com/bench) (Google) | Best configurations fully pass **40%** of 30 long tasks. Average completion is 81-88%. | Run by the platform's owner. Hard tasks: the human solutions change a [median of 2,336 lines](https://research.google/pubs/android-bench-measuring-frontier-coding-agents-on-long-horizon-mobile-engineering/). |
| [React Native Evals](https://github.com/callstackincubator/evals) (Callstack) | Top score [96.1%](https://benchlm.ai/benchmarks/reactNativeEvals), as listed by a third party | Run by a React Native consultancy. Small tasks, judged by a model [reading the code](https://github.com/callstackincubator/evals), not by running the app. |

Three details from Android Bench are useful here:

- When agents could run the tests, the best pass rate rose to [84%](https://research.google/pubs/android-bench-measuring-frontier-coding-agents-on-long-horizon-mobile-engineering/), against 41% with the tests hidden. Good tests written first matter a great deal.
- Most failed runs missed a requirement rather than failing to build.
- The top-listed configuration passed the "add Media3 playback" task in [5 of 5 runs](https://developer.android.com/bench). That task was video in an existing app, not background audio.

**Opinion, not evidence:** that models write better TypeScript because there is more of it. Expo makes this point, then adds that code volume [does not show how often an agent finishes a feature correctly](https://expo.dev/articles/choosing-a-mobile-stack/which-mobile-stack-for-ai-coding-agents).

## 5. Upkeep

| | Expo | Native |
| --- | --- | --- |
| Release pace | [Three SDKs a year](https://docs.expo.dev/versions/latest/), each tied to one React Native version | AGP, Kotlin, Compose and Media3 release separately |
| Skipping releases | Expo recommends upgrading [one SDK at a time](https://docs.expo.dev/workflow/upgrading-expo-sdk-walkthrough/) | No such rule found, but AGP requires a [minimum Gradle version](https://developer.android.com/build/releases/about-agp) |
| Help with versions | `expo install --fix`, `expo-doctor`, upgrade skill | [Compose BOM](https://developer.android.com/develop/ui/compose/bom), AGP 9 upgrade skill |
| Recent breakage | SDK 58 has a [long list](https://expo.dev/changelog/sdk-58), including file writes becoming asynchronous | AGP 9 was large enough to need [its own upgrade skill](https://developer.android.com/build/releases/about-agp) |
| Getting an audio fix | Wait for an Expo release. One audio-focus fix was [not backported to SDK 57](https://github.com/expo/expo/issues/50072). | Update Media3 alone |

**Inference:** an app installed by APK can stay on old versions for a long time in either case. After a year untouched, Expo would mean about three SDK upgrades in sequence. Native would mean a set of version changes that can be made separately, with fewer layers. Native looks lighter, but no measured comparison was found.

## 6. If an iPhone version is wanted later

**Lost by going native:** the user interface and the audio service would not run on iPhone as they are. With Expo, most of the code would carry over, although audio would still need separate testing. `expo-audio` has its own [open iOS bugs](https://github.com/expo/expo/issues/53110).

**What can be kept:**

- Kotlin Multiplatform is [stable on Android and iOS](https://kotlinlang.org/docs/multiplatform/supported-platforms.html), and Google [supports it for shared business logic](https://developer.android.com/kotlin/multiplatform).
- Compose Multiplatform is also [stable on iOS](https://kotlinlang.org/docs/multiplatform/supported-platforms.html), so the Compose screens could be shared rather than rewritten.
- Room, SQLite and DataStore [support iOS](https://developer.android.com/kotlin/multiplatform). Media3 is not on that list, so audio would need a separate iOS implementation.

**Low-cost precautions:** keep timing, spaced repetition, import and data rules in a Kotlin module with no Android imports, and put the player behind a small interface. Do not set up Multiplatform now.

An iPhone version would also need a Mac or a paid signing route in either case. See [pwa-audio-client.md](pwa-audio-client.md), section 7.

**Spaced repetition** slightly favours TypeScript: [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs) is active and MIT-licensed. [FSRS-Kotlin](https://github.com/open-spaced-repetition/FSRS-Kotlin) has had no commits since August 2025, and GitHub detects no licence. [rs-fsrs-java](https://github.com/open-spaced-repetition/rs-fsrs-java) is MIT-licensed. A small in-house implementation is another option.

## 7. What would change the answer

- **An iPhone version becomes a commitment.** Expo then has its main benefit back.
- **Every change must be reviewed by someone who does not read Kotlin.** Shopify's React Native engineers found Compose [manageable](https://shopify.engineering/shop-app-migration), but they had native experts beside them.
- **A small trial fails.** Build one screen and a playback service in Kotlin. Lock the phone, pause for 1, 10 and 60 minutes, and resume. If an agent cannot get this working and tested, reconsider.

## 8. Not confirmed

- Any behaviour on a real phone, for either option.
- Discord's reasons, and whether AI played a part. The CTO's original post was not read.
- Coinbase's reasons beyond its job posts. No engineering post was found.
- Whether other companies moved in either direction. Search coverage was incomplete.
- That #48413 and #52192 share a cause, and whether #48413 still occurs in SDK 58.
- How `expo-audio` behaves after a pause of more than 10 minutes.
- Which Media3 release will include the fix for #3490.
- Any direct measurement of how well models write Compose compared with React Native.
- Build times and upgrade effort for a small app.
- Current React Native Evals scores from Callstack itself. Its results page returned an error.
