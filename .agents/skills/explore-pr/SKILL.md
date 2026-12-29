---
name: explore-pr
description: "Browser exploratory of a PR's change on the local stack: the issue's acceptance criteria plus edge cases, with screenshots and a findings.md as evidence."
disable-model-invocation: true
argument-hint: "<PR> [#issue] [--video]"
---

Run the PR's change in a real browser and check it the way someone learning a language would: opening a book, reading and listening at the same time. This is the reviewer's own look at the change, on top of the code review.

It runs the PR's code, so the tree must have execution cleared (`/review-pr-flow` → *PR code is untrusted*). Inside `/review-pr-flow` this skill runs as the `explore` subagent; standalone, the invoker runs it in the tree that holds the PR branch.

The repo is `lucianorarrua/awen`, under the personal `lucianorarrua` account, which may not be the active `gh` account: prefix every `gh` call with `GH_TOKEN="$(gh auth token --user lucianorarrua)"`.

## Inputs

- **PR** number, and the **issue** number: given, or read from the PR body (`Closes #N`, `Fixes #N`).
- **`--video`**: also leave a video of the run (see *Video*). Without it, screenshots only.
- **Evidence dir**, always in the main checkout (a worktree gets deleted), git-ignored: `<main>/.ignore/evidence/pr-<N>-issue-<M>/` with an issue, `<main>/.ignore/evidence/pr-<N>/` without one. `<main>` is `dirname "$(git rev-parse --path-format=absolute --git-common-dir)"`.

## 1. Charter

Read the issue and any spec or parent issue it links (`gh issue view <N> --comments`), the PR description, and the PR diff (`git diff origin/<base>...HEAD`) to learn which screens, endpoints, data and playback behaviour moved.

Write the charter at the top of `findings.md` before touching the browser: one row per acceptance criterion, then the edge cases the diff makes plausible. Look for edge cases in these classes:

- **Playback**: play, pause, seek, speed change, the end of a chapter and of the book. The highlighted text matches the audio at every point.
- **Content**: an empty or very long chapter, long words and paragraphs, accents and non-Latin scripts, a right-to-left language, text with no audio and audio with no text.
- **Translations and lookups**: a word or sentence with no translation, one that repeats in the page, punctuation around the selected word.
- **Progress**: the position in the book survives a reload, and changing chapter and coming back.
- **Error states**: a failing API request, audio that fails to load or loads slowly, a malformed book file.
- **Navigation and layout**: reload, back button, a deep link straight to a book or a chapter, a phone-width viewport.

Done when every acceptance criterion has a row and every class above has either a case or a one-line reason it does not apply.

## 2. Stack

Start the app the way `AGENTS.md` on `origin/main` says (`git show origin/main:AGENTS.md`); without one, the way `README.md` and the manifests say (`package.json` scripts, `Makefile`, `docker-compose.yml`). If you cannot find how to start it, stop and report that.

- **Shared services**: a database or other containers already running locally may be shared by every checkout. Use them as they are; the stack you start is only the app processes, on ports nobody else holds. Do not stop, recreate or reset a container you did not start.
- **Free ports**: pick them with `ss -ltn` and check that no listener is already there. Another checkout's dev servers keep running untouched. Pass the ports through the variables the app reads (the dev server's port, the API base URL the frontend points to).
- **Migrations and data loads**: a PR that adds a migration or a seed is applied to the local database. That is expected; say so in the report. A flow that calls a paid API (text-to-speech, transcription, translation) uses fixtures or cached results; without them, **stop and ask the human**, naming the call and its rough cost.
- **Background jobs**: start a worker only when the diff touches it or the flow under test needs it. If a worker from another checkout is alive and would take the same jobs, **stop and ask the human** before starting yours.

Track the pid and port of every process you start.

## 3. Browser

Drive it with the `browser-use` skill, in your own **headless** Chrome:

- Launch it with a temp profile on a CDP port verified free with `ss -ltnp`, then confirm the listener is your process before attaching. Every other Chrome on the machine belongs to someone: the user's own browser or another session.
- Pass a unique `BU_NAME=<explore-pr-N>` on **every** `browser-use` call, the first one included: the default daemon may be bound to the user's Chrome.
- Headless Chrome may block autoplay: launch it with `--autoplay-policy=no-user-gesture-required`. Audio cannot be heard, so check playback on the media element through `js(...)` (`currentTime`, `paused`, `playbackRate`, `error`), and compare `currentTime` with the text highlighted at that moment.
- Custom select or menu components that ignore plain clicks (Radix and similar): open the trigger and pick the `[role=option]` / `[role=menuitem]` with a synthetic `pointerdown` → `pointerup` → `click` sequence (`PointerEvent` with `pointerType: 'mouse'`, `button: 0`, coordinates inside the element), and re-query the DOM between clicks.
- When a screen is ambiguous, confirm the outcome on the backend with a read: the API response, a query against the local database, or the data file the layer loads.

### Video

With `--video`, call `start_recording("pr-<N>", title="PR #<N> <#issue>")` before the first charter row and keep the directory it returns; call `stop_recording()` after the last one. The recorder saves one frame per screen-changing helper (`goto_url`, `click_at_xy`, `type_text`, `wait`, …) and none for `js(...)`, so after an interaction driven through `js(...)`, such as a player control or a custom select pick, call `wait(0.5)` to put the result on film. Then encode the frames as they are, uncut and unedited:

```bash
ffmpeg -framerate 1 -i <recording-dir>/%04d.jpg -vf "scale=trunc(iw/2)*2:trunc(ih/2)*2" -c:v libx264 -pix_fmt yuv420p <evidence-dir>/exploratory.mp4
```

The video is extra evidence; every charter row still gets its screenshot.

## 4. Execute

Walk the charter row by row and give each a result: **pass**, **fail** or **blocked** (with what blocked it). Take a screenshot for every result and save it to the evidence dir as `NN-<slug>.png`, numbered in charter order. A **fail** gets a severity (critical / major / minor), the steps to reproduce, the expected and the observed result, and the likely `file:line` in the diff, so it can be fixed like a review finding. A defect outside the issue's scope is still recorded, marked as such.

Done when every charter row has a result and its evidence file.

## 5. Teardown

Stop every process you started, by the pid you tracked and only after `readlink /proc/<pid>/cwd` confirms it is under your tree (`pkill -f` on a path also matches other sessions' processes). Close your Chrome and delete its temp profile. Leave the data you created in place and list it in `findings.md`.

## 6. findings.md

In the evidence dir, in the language the PR is written in (unless `AGENTS.md` says otherwise):

```markdown
# Exploratory — PR #<N> (#<issue>)

Commit `<short sha>` · <YYYY-MM-DD> · app :<port> · api :<port or none> · migration/seed applied <name/none> · video <exploratory.mp4/none>

## Verdict

<pass / defects found / blocked>: <one sentence>

## Acceptance criteria

| #   | Criterion | Result | Evidence |
| --- | --------- | ------ | -------- |

## Edge cases

| Case | Result | Evidence |
| ---- | ------ | -------- |

## Defects

### D1 — <title>

Severity · Steps · Expected · Observed · Likely file:line · Evidence · In issue scope: yes/no

## Not covered

<what was left out and why>

## Data created

<rows, files, loads created in the local database or data dirs>
```

## 7. Report and publish

Report to the invoker **in Spanish**: the verdict, each defect in one line, what was blocked, and the evidence dir path.

Publishing is a side effect: only with the human's explicit yes (inside `/review-pr-flow`, the main session asks and relays the answer). It is one PR comment, in the language of `findings.md`, written for the PR author: `## AI Exploratory Test`, the verdict, the acceptance-criteria and edge-case tables, then each defect with its steps, expected and observed result. Post it with `gh pr comment <N> --body-file <tmp file>`; the evidence dir and its files are never uploaded or linked. `gh` cannot attach images, so the Evidence column carries the screenshot names and the comment ends with "Screenshots are held locally by the reviewer."
