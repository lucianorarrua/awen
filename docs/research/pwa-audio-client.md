# Is a PWA a dependable client for a synchronized audiobook reader?

Checked on 2026-12-29 against [Chrome 159 for Android](https://chromiumdash.appspot.com/fetch_releases?channel=Stable&platform=Android&num=2). The target phone is Android. Books are imported whole and must play with the laptop off and no internet. Nothing was run on a phone.

Labels:

- **Documented**: stated by a spec, vendor document or engine source.
- **Reported**: a bug report that its vendor has not confirmed in public.
- **Inference**: this document's own conclusion.

## Answer

**On Android, start with a PWA, and commit to it only after it passes the test in section 8.** No documented blocker was found for offline storage, locked-screen playback or word highlighting. Two weaknesses remain:

1. After a long pause, Android may stop Chrome, so resuming could mean reopening the app.
2. The books live in Chrome's storage. Clearing Chrome's site data deletes them.

**If either is unacceptable, or the test fails, build an APK.** It costs nothing today and can be built on Linux.

- **Capacitor with a native audio plugin** reuses the web interface, so it is the natural fallback from a PWA.
- **Expo** is the better choice if starting native from day one, because its own audio library documents locked-screen playback.

An APK is the more dependable option on paper. The PWA is recommended first because it is less work to build and update, and most of it carries over to Capacitor.

## 1. Audio with the screen locked

### Chrome PWA

- **Documented:** Chrome's player [keeps unmuted audio playing when the page is hidden](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/platform/media/web_media_player_impl.cc).
- **Documented:** during playback Chrome runs a [media foreground service with a notification](https://github.com/chromium/chromium/blob/main/components/browser_ui/media/android/java/src/org/chromium/components/browser_ui/media/MediaNotificationController.java). Android 17 [requires such a service](https://developer.android.com/about/versions/17/changes/bg-audio) for background audio.
- **Documented:** Media Session, including `seekto`, is [supported in Chrome for Android](https://github.com/mdn/browser-compat-data/blob/main/api/MediaSession.json).
- **Documented:** when dismissible media is paused, Chrome's service [no longer qualifies as foreground](https://github.com/chromium/chromium/blob/main/components/browser_ui/media/android/java/src/org/chromium/components/browser_ui/media/MediaNotificationController.java) (`shouldBeForeground()`).
- **Documented:** browsers can [freeze or discard hidden pages](https://developer.chrome.com/docs/web-platform/page-lifecycle-api) to save resources.

**Inference:** uninterrupted listening should work. After a pause, Android is free to kill Chrome, and the lock-screen controls would go with it. Save the position often so that reopening the app resumes at the right word.

No open Chrome bug about this was found, but the Chromium tracker could not be searched directly. That is weak evidence. One [forum report](https://community.e.foundation/t/the-app-1tuner-pwa-how-to-get-it-to-sound-decently-with-screen-locked/48990) describes choppy PWA audio with the screen off on a de-Googled phone.

### Native app

- Android's Media3 library keeps a paused service in the foreground for [10 minutes](https://developer.android.com/media/media3/session/background-playback). It can also offer resumption after the service has stopped or the phone has restarted, if the app implements it.
- This is better than Chrome's behaviour, but a native app can also be stopped after a long pause.

## 2. Full offline use

### Chrome PWA

| Question | Finding |
| --- | --- |
| Starting with no internet | A [service worker](https://web.dev/learn/pwa/service-workers) serves the app from its cache. The first visit and the installation need a connection. |
| Space | Up to [60% of total disk per origin](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria). This is a limit, not reserved space. |
| Automatic deletion | By default, the least recently used sites can be deleted when the phone runs low on space. [Persistent origins are skipped](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria). |
| Getting persistence | Chrome decides without a prompt. [Being installed is one factor](https://web.dev/articles/persistent-storage), not a guarantee. |
| Manual deletion | Clearing Chrome's site data [also clears the installed app](https://web.dev/articles/webapks). Persistence does not prevent this. |
| Large files | OPFS is [available since Chrome 109](https://github.com/mdn/browser-compat-data/blob/main/api/StorageManager.json). |

**Playing stored audio.** Seeking needs partial reads. There are two routes:

- A service worker over the Cache API must answer range requests itself. Workbox has a [plugin for this](https://developer.chrome.com/docs/workbox/serving-cached-audio-and-video).
- The Fetch standard defines [ranges for `blob:` URLs](https://fetch.spec.whatwg.org/#scheme-fetch), so an OPFS file can play through an object URL.

**Inference:** use OPFS with one audio file per chapter and object URLs. This keeps the service worker out of the audio path. IndexedDB suits the text index and reading position.

The app should call `persist()`, show whether it was granted, and verify each book after import. Keep the original package on the laptop.

### Native app

Files go in the app's private storage, which is separate from Chrome's data. For Capacitor this means its [Filesystem plugin](https://capacitorjs.com/docs/apis/filesystem), not browser storage.

## 3. Importing a book

**Host the PWA on public HTTPS.** Installation requires [HTTPS or localhost](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable), so a plain `http://192.168.x.x` address does not work. GitHub Pages is [available on the free plan for public repositories](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages). Only the app is hosted there, never the books.

| Route | What it needs |
| --- | --- |
| **File picker (recommended)** | Copy the package to the phone by USB or any file transfer, then pick it. A normal file input works, and [`showOpenFilePicker` exists since Chrome 132](https://github.com/mdn/browser-compat-data/blob/main/api/Window.json). |
| PWA downloads from the laptop | Chrome asks for [local network permission](https://developer.chrome.com/blog/local-network-access). Private IP and `.local` addresses are then exempt from mixed-content blocking. The laptop must also [send CORS headers](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access). |
| Laptop serves the PWA over HTTPS | A private certificate on the phone. Chrome [considers locally managed certificates](https://chromium.googlesource.com/chromium/src/+/main/net/data/ssl/chrome_root_store/faq.md). More setup for no clear gain. |
| Native app downloads from the laptop | Apps that target Android 17 need the [`ACCESS_LOCAL_NETWORK` permission](https://developer.android.com/privacy-and-security/local-network-permission). Expo SDK 58 [targets API 36](https://docs.expo.dev/versions/latest/), so it is not affected yet. |

**Inference:** the picker avoids certificates and network permissions, and works for a PWA and an APK. Import briefly needs space for two copies. The app should copy in chunks rather than load the package into memory.

## 4. Highlight precision

- `timeupdate` is too coarse for words: Chrome fires it at a [250 ms periodic interval](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/core/html/media/html_media_element.cc).
- Read `currentTime` inside `requestAnimationFrame` instead. The HTML standard calls the value an [approximation](https://html.spec.whatwg.org/multipage/media.html#official-playback-position).
- `preservesPitch` is [supported since Chrome 86](https://github.com/mdn/browser-compat-data/blob/main/api/HTMLMediaElement.json). Chrome's [time-stretching algorithm](https://chromium.googlesource.com/chromium/src/+/main/media/filters/audio_renderer_algorithm.h) is designed to keep pitch.

**Inference:** word highlighting at 0.7x-1.0x is feasible, and the web is not at a disadvantage here. Native libraries report position periodically too (section 6). No source gives an accuracy figure. Bluetooth delay may shift the highlight, so plan a manual offset.

## 5. Are PWAs in decline?

**On Android, no evidence of decline was found:**

- Chrome 158 added [`navigator.install`](https://github.com/mdn/browser-compat-data/blob/main/api/Navigator.json), including on Android.
- Chrome 144 [reworked how installed web apps update](https://developer.chrome.com/blog/improvements-to-web-app-updates).
- Chrome added a [permission step for local network access](https://developer.chrome.com/blog/local-network-access). This is a new restriction, but it does not affect offline use.

**The concern has a real basis on iOS:**

- In 2024 Apple removed Home Screen web apps for EU users in a beta, then [reversed the decision](https://techcrunch.com/2024/03/01/apple-reverses-decision-about-blocking-web-apps-on-iphones-in-the-eu/) (press coverage).
- iOS audio bugs stay open for years (section 7).
- Against that, since iOS 26 [every site added to the Home Screen opens as a web app by default](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/).

## 6. APK alternatives

| | Capacitor 9 | Expo SDK 58 | Flutter |
| --- | --- | --- | --- |
| Reuses the PWA interface | Yes | Logic only, if written in TypeScript | No |
| Locked-screen audio | **Needs a third-party plugin**, such as [`@capgo/capacitor-native-audio`](https://github.com/Cap-go/capacitor-native-audio) | [First-party `expo-audio`](https://docs.expo.dev/versions/latest/sdk/audio/) | [`just_audio`](https://pub.dev/packages/just_audio) with [`audio_service`](https://pub.dev/packages/audio_service) |
| Slow playback | [0.25x to 4x](https://github.com/Cap-go/capacitor-native-audio); pitch behaviour not confirmed | [From 0.1x, with pitch correction](https://docs.expo.dev/versions/latest/sdk/audio/) | [Speed](https://pub.dev/documentation/just_audio/latest/just_audio/AudioPlayer/setSpeed.html) and [pitch](https://pub.dev/documentation/just_audio/latest/just_audio/AudioPlayer/setPitch.html) are separate settings |
| Position updates | [Configurable interval](https://github.com/Cap-go/capacitor-native-audio) | [500 ms by default, configurable](https://docs.expo.dev/versions/latest/sdk/audio/) | [200 ms by default, configurable](https://pub.dev/documentation/just_audio/latest/just_audio/AudioPlayer/createPositionStream.html) |
| Large import | [File picker plugin](https://github.com/capawesome-team/capacitor-plugins); its docs warn against loading large files into memory | [Built-in picking and downloads](https://docs.expo.dev/versions/latest/sdk/filesystem/) | Not researched |

Points that matter:

- **Wrapping the PWA in Capacitor is not enough.** Android WebView [does not support Media Session](https://github.com/mdn/browser-compat-data/blob/main/api/MediaSession.json), so an HTML audio element there gets no lock-screen controls from the page. Audio must move to a native plugin.
- **Expo needs lock-screen controls switched on.** Without them, background audio [stops after about 3 minutes](https://docs.expo.dev/versions/latest/sdk/audio/).
- **Native is not free of bugs.** `expo-audio` has an open report of a [crash when moving to a track added later](https://github.com/expo/expo/issues/52192). `audio_service` has one of a [Play button that stops working on some phones](https://github.com/ryanheise/audio_service/issues/1196).

### Installing an APK and developer verification

**Today:**

- Verification has applied since 2026-09-30 only to [participating stores in Brazil, Indonesia, Singapore and Thailand](https://developer.android.com/developer-verification).
- [Direct sideloading is not affected yet](https://developer.android.com/developer-verification/guides/faq).

**From 2027**, Google plans to extend it to [all apps on certified Android devices](https://developer.android.com/developer-verification/guides). No exact global date was found. The options will be:

| Route | Cost | Requirements |
| --- | --- | --- |
| [ADB install](https://developer.android.com/developer-verification/guides/faq) | Free | A computer for each install or update. No verification. [Works over Wi-Fi](https://developer.android.com/tools/adb) on Android 11+. |
| [Limited distribution account](https://developer.android.com/developer-verification/guides/limited-distribution) | Free | Up to 50 devices. No government ID, but it needs a Google account with 2-step verification and a payments profile with legal name and address. |
| [Advanced flow on the phone](https://developer.android.com/developer-verification/guides/faq) | Free | One-time setup with a restart and a one-day wait. Must stay enabled for updates. |
| [Full account](https://developer.android.com/developer-verification/guides/faq) | 25 USD | Identity verification. |

For one phone and a Linux laptop, ADB is enough, now and under the announced rules.

**Builds:** Android apps build locally on Linux with the Android SDK, for example with [Expo](https://docs.expo.dev/guides/local-app-development/) or [Flutter](https://docs.flutter.dev/platform-integration/android/setup). Expo's cloud build service is optional; its free plan lists [15 Android builds](https://expo.dev/pricing). Keep the signing key safe, because [a lost key prevents registering the app](https://developer.android.com/developer-verification/guides/faq).

Nothing was purchased or signed up for.

## 7. iPhone, in brief

Do not depend on a PWA on iOS 27.3.

- **Reported:** lock-screen controls disappear [10 seconds after a pause](https://bugs.webkit.org/show_bug.cgi?id=336598), including in Home Screen apps. WebKit's [source change](https://github.com/WebKit/WebKit/commit/a09645c2ee47) supports the explanation.
- **Reported:** the lock-screen scrubber is [disabled when a page uses Media Session](https://bugs.webkit.org/show_bug.cgi?id=325118).
- Storage is not the problem: Home Screen apps are [exempt from Safari's 7-day deletion](https://webkit.org/tracking-prevention/).
- A native app would need either free signing that [expires every 7 days](https://developer.apple.com/help/account/basics/about-your-developer-account) and a Mac, or a membership at [99 USD per year](https://developer.apple.com/support/enrollment/).

## 8. Smallest test on the phone

Build one static HTTPS page with a manifest, a service worker, a file input, a copy into OPFS, an `<audio>` element, Media Session handlers and a highlight driven by `requestAnimationFrame`. Use one real chapter, a second short chapter and a dummy file of about 500 MB.

Install it and import the files. Then turn the laptop off, enable airplane mode and restart the phone.

1. The app opens, `persist()` was granted, and all files are intact.
2. It plays at 0.8x with the screen locked for 45 minutes, across a chapter change.
3. **Pause from the lock screen and press Play after 1, 10 and 60 minutes.** Note when the controls stop working.
4. Skip back and scrub from the lock screen.
5. Listen at 0.7x and 1.0x, on the speaker and on Bluetooth, and watch the highlight.

How to read the result:

- Failure in 1 or 2 rules out the PWA. Build the APK.
- Failure in 3 after a long pause is a judgement call: is reopening the app acceptable?
- Before moving to an APK because of 3, run the same check on a minimal native build. A native app may also be stopped.

## 9. Not confirmed

- Any behaviour on a real device.
- How long Chrome keeps lock-screen controls after a pause, and how the phone maker's battery management affects it.
- The absence of Chrome background-audio bugs (the Chromium tracker was not searchable).
- Importing files of several hundred MB through the picker, and playing large OPFS files through object URLs.
- The current rules Chrome uses to grant persistence. The published list is not recent.
- How the 2027 verification rules will treat web apps that Chrome installs.
- Highlight error in milliseconds, for web or native players.
- Reliability of the Capacitor, Expo and Flutter audio libraries in practice. Their documentation was read; their issue trackers were only sampled.
