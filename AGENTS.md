# awen

An audiobook reader for language learners.

## Layout

- `apps/` holds one folder per program, each with its own build: `apps/pipeline` (TypeScript, runs on the laptop) and `apps/android` (Kotlin, the reader on the phone). A new program goes here too.
- `docs/spec/` is what the programs share. They have no code in common, only the file format and the test cases.
- `packages/` does not exist yet. Create it, with a pnpm workspace, when a second TypeScript program needs code from the first.
- `design/` is the visual reference for the app.
- `.github/workflows/ci.yml` has the checks of every program. A tool that the tests need is installed there in the same PR.

## Language

- Write all code in English: identifiers, comments, tests, and log and error messages.
- Write all documentation in English, including commit messages, issues and pull requests.
- Write the UI in English for now.
- Book content and translations are data: keep them in whatever language they need.

## Ground rules

- **Anything that costs money needs an explicit yes first.** That covers calls to a paid API (text-to-speech, transcription, translation, an LLM), batch jobs over a whole book, creating or resizing a cloud resource, and enabling a paid tier. The ask names what will run, roughly what it costs, and whether it is one-off or recurring. An approval covers only the action it was given for, and a task phrased as "set up X" does not approve X's cost. When you can't tell whether something costs money, treat it as if it does. Code that adds cost once it runs says so before you write it, and again in the PR description.
- **If a plan contradicts a rule here or an ADR, stop and raise the conflict** before continuing. Never depart silently from an approved spec.
- **The specification describes the app as it is now.** `docs/spec/` holds what each screen does, the `.awen` format and shared test cases in JSON, with no Android detail, so that another app could be built from it. A PR that changes behavior updates it in the same PR. GitHub issues record why and when something changed; when the two disagree about current behavior, `docs/spec/` wins.
- **UI work is done once someone has looked at it.** After a UI change, own or delegated, open the page and check the layout as well as the criteria (overflow, overlap, clipping), or say plainly that it was not looked at. Read every screenshot a subagent returns the same way. Evidence is taken at the last commit; name the SHA when it is older.
- **An audio or screen change in `apps/android/` is tried on the emulator**: run `apps/android/scripts/device walkthrough`, look at its `overview.png`, and check separately any changed state it does not show.

## GitHub account

Run every `gh` command as `/home/larrua/Projects/awen/scripts/gh`, from any folder: it takes the account from the `origin` remote, since the active one may be another. Skills and docs write plain `gh` for it. When it fails, stop and report its message. `git fetch` and `git push` go over SSH and need nothing.

## Branches and worktrees

The main checkout (`/home/larrua/Projects/awen`) stays on `main`, clean and fast-forwarded to `origin/main`: work starts and lands there, and is never done there. The one exception is the user explicitly asking to work in the main checkout or directly on `main`.

**Every implementation gets its own worktree**: anything that will end in a commit (an issue, a fix, a refactor, a docs change). Reading, answering questions and planning need none.

1. **Sweep** (below), then create the worktree from a fresh `origin/main`: `git worktree add .claude/worktrees/<name> -b <branch> origin/main`. The branch is `<type>/<issue>-<slug>` (`feat/12-word-lookup`); `feat`, `fix` and `perf` branches always carry their issue, and only the other types may use `<type>/<slug>`. `<name>` is the branch with `/` replaced by `-`. Worktrees live under `.claude/worktrees/` (git-ignored), never in a sibling directory. A ticket that `/implement-stack` stacks on another starts from that ticket's branch instead of `origin/main`.
2. **Wire up.** Symlink the main checkout's `.env` and `.env.local`, whichever exist, into the worktree. Never link `.env.prod` or any other production secret. Install the dependencies from the lockfile, once the repo has one. PR review worktrees skip this step and follow `/review-pr-flow` instead.
3. **Hand off.** `WORKTREE_SESSION_LAUNCHER`, when set, names a per-developer executable that starts a fresh agent session inside a worktree: `"$WORKTREE_SESSION_LAUNCHER" <worktree-abs-path> <title> <prompt>` (exit 0 = launched). If `git rev-parse --show-toplevel` is already the worktree, work there. Otherwise call the launcher with a self-contained prompt that restarts the same task (the same slash command and arguments, or the request restated in full); on exit 0, report the worktree path and title and stop, since the new session owns the work. On a non-zero exit, report the exit code and output and stop: the launcher can fail after the session already started, so it runs once. With the variable unset, continue in the current session, run every command inside the worktree, and say so in one line.
4. **Finish in the worktree.** The implementation, its commits, `/pr`, and any code review the user asks for all run from that worktree. The work is done when the PR is open and its checks are green: merging is the user's step, and `/land-pr` runs only when they type it. Evidence is the exception: screenshots, logs and recordings always go to the main checkout's `.ignore/evidence/<branch-or-pr>/` (`/home/larrua/Projects/awen/.ignore/evidence/`), because removing a worktree deletes its ignored files without a warning.

### No dead branches or worktrees

A branch and its worktree live exactly as long as their work is open.

**Sweep** before creating a worktree and whenever the user asks for a cleanup: `git fetch --prune origin`, then check every local branch other than `main` and every worktree under `.claude/worktrees/`. One is dead when its PR is merged or closed (`gh pr list --head <branch> --state all --json number,state`), when the issue in its name is closed (`gh issue view <N> --json state`), or when its upstream reads `[gone]` in `git branch -vv`. For each dead one: `git worktree remove <path>`, `git branch -D <branch>`, and `git push origin --delete <branch>` when the remote branch still exists.

Keep, and report to the user: a worktree with uncommitted or untracked changes; a branch holding commits its PR never received (its head is neither the PR's `headRefOid` nor an ancestor of it); a branch with no PR and commits on no remote; and the worktree this session runs in. `/land-pr` sweeps the PR it merges.

## Commit and PR titles

Every subject that lands on `main` follows Conventional Commits: `<type>(<scope>): <summary>`, where `<type>` is one of `feat`, `fix`, `perf`, `refactor`, `chore`, `docs`, `ci`, `test`, `build`, `style`, `revert`. Pick the type by what the change does for the system. `feat`, `fix` and `perf` carry their GitHub issue as scope (`feat(#6): scaffold the reader`); the other types may take an area as scope (`docs(agents): ...`) and need no issue. Add `!` before the colon only when a contract breaks.

The PR title becomes the squash subject on `main`, so check it before `/pr` and before merging. When it does not conform, propose a conforming title and retitle only once the user agrees.

## Agent skills

Skills live once in `.agents/skills/<skill>/`; the `.claude/skills/<skill>` entries are symlinks to them. The skills listed in `skills-lock.json` are upstream copies: never edit them, since an update overwrites the change. Adapt them through `docs/agents/` instead. `implement-stack`, `land-pr`, `explore-pr`, `review-batch` and the commands in `.claude/commands/` are this repo's own.

Several issues are built at once with `/implement-stack`. A PR is reviewed with `/review-pr-flow` (`/review-pr-flow-light` for a small one, `/review-batch` for several) and merged with `/land-pr`.

### Issue tracker

GitHub Issues for `lucianorarrua/awen`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root, created when first needed. See `docs/agents/domain.md`.
