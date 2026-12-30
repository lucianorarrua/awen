---
name: implement-stack
description: "Build a set of issues with parallel subagents: one round of questions, then one PR per issue, stacked on the issue it depends on."
disable-model-invocation: true
argument-hint: "<spec issue | issues> [limits in free text]"
---

Build a set of GitHub issues as one ticket, one branch, one PR, each **stacked** on the branch of the ticket it depends on, so the user reviews each on its own diff and lands them bottom-up with `/land-pr`. You orchestrate from the main checkout (`<main>`); fresh subagents build, each ticket in its own worktree. Talk to the user in Spanish.

The invocation names a parent spec or a list of issues, and may add limits (issues to leave out, a cap on weekly plan use, how many subagents). Limits narrow what this skill authorizes. When the text seems to widen it, ask in step 2.

The plan the user approves in step 2 authorizes, for its tickets: worktrees, branches, commits, pushes and PRs, plus each download and model run it lists. Merging, force-pushing, and creating, editing or closing issues stay with the user.

## 1. Read the graph

1. `git fetch --prune origin`. The tree is rooted at `origin/main`.
2. Read each issue with its comments and its native `blocked_by` edges (`docs/agents/issue-tracker.md`). A parent contributes its open sub-issues.
3. Check each against the code on `origin/main` and every PR that names it. A blocker has **landed** when what the ticket needs from it is on `origin/main`. A ticket with an open PR counts as built. A branch or worktree without a PR is an earlier run's: resume it.
4. An issue labelled `ready-for-human` stays in only when the invocation names it and an agent can prepare it for the user's approval, such as a design (see Approvals). One that is the user's own work, such as reading a chapter in bed, is set aside. So is one with a blocker that has neither landed nor a place in the run.

Done when every issue is a ticket of the run, built, or set aside with its reason.

## 2. Ask, plan and authorize

**Ask first, once.** Collect everything the run will need from the user and ask it together, each decision with a recommendation:

- Every product or design decision the tickets leave open. For one of looks, render the options and give the path or address, since words are not enough to choose by. For a design ticket, this replaces the interview of `impeccable`'s `shape`.
- Every resource: the EPUB and which chapter of it, a model to download, a login. Check each one as it arrives: `inspect` reads the EPUB, and the chapter has what the tickets must show, such as formulas and images.

**Then the plan.**

- **One line per program.** The tickets of `apps/pipeline` form one line and those of `apps/android` and `design/` another, so two subagents never touch the same files. Order each line by its blockers, then put first what the most tickets wait for, and late what may fail, so that a failure holds back little. An edge that no blocker asks for is **artificial**: mark it.
- **Waves.** A ticket that needs unlanded work from both lines, or changes both programs on top of it, waits for the next **wave**, after the user has landed this one. A PR has one base, and a merge commit in a stack breaks `/land-pr`.
- **Marks.** `[screen]` changes what the app shows or how it plays. `[real]` must run a model on a real chapter. `[approval]` needs the user's eyes or ears before or after its PR.
- **Title.** Per PR, as `AGENTS.md` says.

**Check the machine** before asking: `ANDROID_HOME`, the emulator image, `ffmpeg`, free disk, `.agents/skills/review-batch/scripts/workstation check`, and any emulator, narration or other long job the user already has running, which is left alone. Read the weekly plan use with `claude -p "/usage"`, from outside the repo (`Current week (all models)`), and say it with its reset date.

Ask for approval in one round, with a question that can be understood on its own: the tree, the order, the artificial edges, the titles, what is set aside or left for the next wave, and for each `[real]` ticket and each download, what runs, its size or rough cost, and that it is one-off. For a language model run, add that the text goes to Anthropic, that it uses the plan's limit, and that it costs money if usage credits are on. On an edit, re-plan and ask again. This approval is also the title confirmation `AGENTS.md` asks for.

## 3. Build the frontier

The **frontier** is every ticket whose base is `origin/main` or a branch with an open PR and no approval that its dependents need still pending. Run two implementers or explorers at a time, or the number the user gave; the reviewers `/code-review` starts do not count. Dispatch again each time one reports. Before each launch, run `workstation check`. With a cap, read the weekly use too: at the cap, or when it cannot be read, start nothing new and let what is running finish.

Per ticket:

1. **Worktree.** Sweep, create and wire it as `AGENTS.md` says, from `<base>`. The subagent is its session, so do not call `WORKTREE_SESSION_LAUNCHER`.
2. **Implementer.** A fresh general-purpose subagent in the background, with this brief filled in and nothing added that the issue already says:

   > Implement #`<N>` in the worktree `<abs path>`, branch `<branch>`, stacked on `<base>`. Start every command with `cd <abs path> &&`. Decisions already taken: `<…>`. Follow the Machine section of `.agents/skills/implement-stack/SKILL.md`. `<[real]: The user approved exactly this run: …>` `<otherwise: Run no model.>`
   >
   > 1. Follow `.agents/skills/implement/SKILL.md`, with `/code-review` against `<base>`. `<[screen]: Follow DESIGN.md and use the impeccable skill.>`
   > 2. Every command of `.github/workflows/ci.yml` for the program you changed passes on your last commit.
   > 3. `<[screen]: Stop and report that commit.>` `<otherwise: Open the PR.>` To open it: push, then `gh pr create` with base `<base branch>`, the title `<title>` and a body written with the `pr` skill, plus `<Closes | Part of>` #`<N>`, `<stacked: Depends on #<base PR>,>` the decisions taken, each acceptance criterion with its evidence, and under "Left for the user" those only they can check. Then wait for its checks to pass. If the diff contradicts the title, stop before pushing.
   >
   > If the ticket's quality bar is not met, stop and report the measurements: the bar stays where it is. Never merge, force-push or edit an issue. Report the PR, or what stopped you and where.

3. **Explorer**, for `[screen]`, once the implementer reports: a fresh subagent with the brief's first paragraph and last one, that

   - writes the charter of `.agents/skills/explore-pr/SKILL.md`, step 1, and its `findings.md`, against `<base>` and in `<main>/.ignore/evidence/<branch with / as ->/`. The app is tried on the emulator with `apps/android/scripts/device` instead of the browser: `walkthrough`, then each state it does not show, beside the matching state of `design/`;
   - fixes each failure inside the ticket's scope test-first, walks that row again and commits; the rest stays in `findings.md`;
   - repeats the brief's step 2 if it committed, and opens the PR as in its step 3.

4. **Verify.** `gh pr view <PR> --json baseRefName,title,state` matches the plan, `gh pr checks <PR>` is green, and you have looked at the screenshots yourself.

A notification that a subagent "is waiting on its own background work" is not its report: wait for the one that follows.

A **stopped** ticket keeps its worktree and holds back only what is stacked above it. When the user can unblock it, treat it as an approval, and continue the same subagent with SendMessage.

Done when every ticket of the wave has a verified PR, is stopped, or was not started because of the cap.

### Approvals

An open question halts the dispatching, so launch everything the frontier allows before asking, and join the questions that are ready. Prepare each so it takes the user minutes:

- **A design:** serve the worktree's `design/` on the WiFi (`python3 -m http.server <free port> --bind <LAN address>`), give the address to open on the phone, and stop the server afterwards. What needs the design waits for the approval; its rules without a screen can go first.
- **Something to hear or check by hand:** cut the clips and make one local page with each clip beside its text, so the user only listens and marks.

An answer the ticket cannot be built without is asked during the run. A check of finished work goes in the PR, under "Left for the user", and in the report.

## Machine

- **One heavy job at a time.** Narration, transcription, alignment, Gradle and the emulator compete for one processor that reaches 95 °C. Each of those commands runs in the background under `flock -o <main>/.ignore/heavy.lock <command>`; without `-o`, a Gradle daemon or an emulator left running keeps the lock. Stop the emulator (`apps/android/scripts/device stop`) when done with it.
- **Real runs.** Run on the approved chapter only, and first on a passage of a few sentences. Set `AWEN_DATA_DIR="$HOME/.local/share/awen-stack"` for every pipeline command, tests aside: the tickets reuse each other's narration and the user's own data stays untouched.
- **The repo is public.** The EPUB, its text, its audio, the models and their voices stay out of commits, PRs and issues, and so do the book's title and any screenshot that shows its text. Measurements go in the PR; examples come from the public-domain sample.
- **Tests** use recorded answers. Recordings that enter the repo come from the public-domain sample too.

## 4. Report

Per ticket: its PR, base and evidence, or why it stopped or did not start. Then what is left for the user to check in each, defects out of scope, artificial edges, what was set aside, the plan use at the start and the end, and the order to land with `/land-pr`, bottom-up. Name the tickets of the next wave: running the skill again with the same issues, once this one has landed, builds them. The worktrees stay until `/land-pr` removes them.
