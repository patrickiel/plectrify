---
name: release
description: Walk a Plectrify release through RELEASING.md, from bumping VERSION to the Discord post. It finds where a release in flight stands and picks up from there, rewrites the runner's raw commit-bullet notes into player-facing release notes, and stops for the user's go-ahead before each step that publishes anything. Use it when the user wants to cut, ship, publish, promote or announce a release or a new version, asks how a release in progress is going, or wants the release notes or the Discord announcement written.
argument-hint: "[version, e.g. 0.1.11 | status | notes | promote | announce]"
---

# Release Plectrify

`RELEASING.md` is the authority. Read it at the start of every run: this skill
puts its steps in order and adds the checks between them, and if the two ever
disagree, the file wins. Releases are built only on GitHub Actions.
`pnpm release` refuses to run anywhere else, so never run it or a
`scripts/release*.ts` locally. The local equivalent is `pnpm app --dist`,
which publishes nothing.

The release has five steps. Three of them publish to the outside world, and
one of those can't be undone. Before each such step, tell the user exactly what
is about to happen and wait for a yes. Approval for one step doesn't carry over
to the next. Never merge a PR yourself, as with `implement-issue`.

| Step | What | Who acts | Reversible? |
|---|---|---|---|
| 1 Prepare | `VERSION` bump PR → merged, CI green on `main` | you open the PR, user merges | yes |
| 2 Release workflow | tag `vX.Y.Z` + GitHub **pre-release** with all three platforms' assets | you dispatch after a yes; user approves the `apt-signing` gate | rebuildable while pre-release (re-run deletes tag + release, **hand-edited notes are lost**) |
| 3 Verify | notes rewritten, pre-release Discord post, `verify-live`, user installs and plays each build | user tests, you write notes and the post | yes |
| 4 Promote | flips the release to **latest**: download buttons, in-app update and APT move to it | you dispatch after an explicit yes | **no**: a promoted version is immutable |
| 5 Announce | Discord post | you post it through the webhook once Promote has finished | no: it is public |

## Discord drafts, on every run

Every run of this skill writes a Discord draft, whatever step it starts or ends
at, so the user never has to ask for one. There are two posts:

- **Pre-release post**, from `discord-prerelease.md` beside this file: asks
  players to test. Drafted as soon as the release notes are (step 3).
- **Release post**, from the template in RELEASING.md step 5: announces the
  promoted version.

Write the draft to the scratchpad as `discord-X.Y.Z-prerelease.md` or
`discord-X.Y.Z.md`, show it as one fenced block, and give the character count.
Before the version exists, draft it from the commits that will ship and say it
is provisional; redraft it from the rewritten notes once those exist.

**The pre-release post is never posted.** Once the pre-release has every
asset and the notes are applied, copy it to the clipboard (commands below) and
say so; the user decides whether and where it goes.

**The release post is posted automatically**, and only once Promote has
finished and `gh release list` shows vX.Y.Z with `isLatest` true and
`isPrerelease` false: the moment it went from pre-release to Latest. Never
before, because until then the download buttons still serve the previous
version. The user asked for this post to go out without a further yes, so
don't ask again; the promotion is what stands in for one. Post it once: if the
run is resumed, check the scratchpad for a `.posted` marker (and ask if unsure)
rather than posting a second time.

The post goes through a Discord webhook for the release channel. Its URL is a
secret: it lives in `~/.plectrify/discord-webhook` (mode 600, beside the
signing keys), never in the repo, a command line, a log or this conversation.
Post the file's text as the message, with mentions disabled so nothing in it
can ping `@everyone`:

```sh
set -o pipefail
id=$(jq -Rs '{content: ., allowed_mentions: {parse: []}}' < <file> \
  | curl -sS --fail-with-body -H 'Content-Type: application/json' \
      --data-binary @- "$(tr -d '[:space:]' < ~/.plectrify/discord-webhook)?wait=true" \
  | jq -er .id) && touch <file>.posted && echo "posted: $id"
```

A message id back means it posted; report it. A failure posts nothing: report
the error and fall back to the clipboard. If the webhook file is missing,
don't look for the URL anywhere else. Copy the post to the clipboard instead
and tell the user how to set the webhook up (Discord: the release channel's
settings → Integrations → Webhooks → New Webhook → Copy Webhook URL, then
`! install -m 600 /dev/null ~/.plectrify/discord-webhook && wl-paste >
~/.plectrify/discord-webhook`, which keeps the URL off the screen). Clipboard,
with no code fence:

```sh
wl-copy < <file>                       # Linux, Wayland ($WAYLAND_DISPLAY set)
xclip -selection clipboard < <file>    # Linux, X11
pbcopy < <file>                        # macOS
powershell -c "Get-Content -Raw <file> | Set-Clipboard"   # Windows
```

## 0. Find out where things stand

Don't assume a release starts from scratch, because a run may resume halfway
through. Gather all of this in parallel:

```sh
cat VERSION
git fetch origin --tags --quiet && git status -sb
gh release list --limit 5 --json tagName,isLatest,isPrerelease
gh run list --workflow release.yml --limit 3
gh run list --workflow promote.yml --limit 3
gh run list --workflow ci.yml --branch main --limit 3
gh pr list --search "bump version" --state open
```

Use that to work out which step is next:

- `VERSION` equals the latest tag and that release is **Latest**: the last
  release is finished, so start at step 1 with a new version.
- An open `release-X.Y.Z` PR: step 1 is waiting on the user to merge it, or
  on CI.
- `VERSION` is on `main`, but there is no tag for it and no Release run: step 2.
- A Release run is in progress: watch it (step 2).
- A pre-release exists for `VERSION`: check its assets
  (`gh release view vX.Y.Z --json assets,isPrerelease,body`), then go on with
  step 3. If the notes are still bare `- feat: …` bullets, they haven't been
  rewritten yet.
- `VERSION`'s release is Latest but nobody has announced it: step 5.

Give the user one line on where the release stands and what comes next before
you do anything else. If the argument names a step (`notes`, `promote`,
`announce`), go to that step, but check that the steps before it are done.

## 1. Prepare: bump `VERSION`

- **Pick the version.** If the user didn't give one, suggest the next patch
  number after the latest tag, *including unpromoted pre-releases*: a
  pre-release that was never promoted still owns its tag, so the next release
  takes a new number and supersedes it, as 0.1.10 did 0.1.9. Suggest a minor
  bump only if the user asks for one. The format is `MAJOR.MINOR.PATCH`, with no `v`.
- **Show what will ship.** List the commits since the last promoted tag
  (`git log --oneline <last-latest-tag>..origin/main --no-merges`) so the user
  can see what they are releasing. If there's nothing user-visible since the
  last release, say so.
- **Working tree.** Follow the same rules as `implement-issue`. If the tree has
  uncommitted changes, ask; never stash anyone's work. Start from an up-to-date
  `main`:
  `git checkout main && git pull origin main && git checkout -b release-X.Y.Z`.
- **The change** is the `VERSION` file alone: one line, ending in a newline.
  Nothing else in the repo carries the version.
- **Commit** `chore: bump version to X.Y.Z`, push, and open a PR with the same
  title. In the body, write "Version bump for the X.Y.Z release (RELEASING.md
  step 1)". If an unpromoted pre-release is being superseded, add a sentence
  saying so and how many commits the release carries since that tag (see #59).
  End with the attribution line the session requires.
- Ask the user to merge it, then wait until CI on `main` is green
  (`gh run watch` on the `ci.yml` run for the merge commit). Step 2 builds
  whatever `main` holds, so don't start it on a red or still-running CI.

## 2. Run the Release workflow

Before you dispatch, confirm three things: `main` contains the merge, `VERSION`
on `origin/main` is the version you're releasing, and no tag `vX.Y.Z` exists
yet. If the tag exists, this is a **re-run**. A re-run deletes the existing
pre-release and tag, notes included, so say that plainly in the question. Then
ask the user, as a question in its own paragraph:

> Run the Release workflow on `main` for version X.Y.Z? This tags `vX.Y.Z`
> and publishes a GitHub pre-release.

On a yes:

```sh
gh workflow run release.yml --ref main -f version=X.Y.Z
gh run list --workflow release.yml --limit 1     # pick up the run id
gh run watch <id> --exit-status                   # run in the background; ~35–55 min
```

- The order is: the **Windows** job tags and creates the pre-release, then the
  **macOS** and **Linux** jobs build at that tag and upload their assets.
- The **Linux job waits for the user to approve** the `apt-signing`
  environment. You can't approve it for them, and you shouldn't. Once Windows
  finishes, tell the user to approve the deployment in the run's page
  (`https://github.com/60cycle/plectrify/actions/runs/<id>`).
- **If a job fails,** read the log (`gh run view <id> --log-failed`) and report
  the actual error. A single failed macOS or Linux job can be re-run on its own
  (`gh run rerun <id> --job <job-id>`); that replaces only that job's assets.
  A failed Windows job means a full re-run, after asking again.
- **When it's done,** check that the pre-release has each platform's assets:
  `Plectrify-win-x64-setup.exe`, `Plectrify-macos-arm64.pkg`,
  `Plectrify-linux-x64.deb`, each with a `.sha256` file; the three
  `release-manifest*.json`; the source zip; and `Packages`, `Release` and
  `InRelease`. Promotion refuses a release that lacks any of these, so it's
  better to find out now.

## 3. Verify: notes, catalogue, playtest

**Rewrite the notes.** The runners don't have the `claude` CLI, so the release
went up with the raw commit subjects as its notes. Write the real notes
yourself:

1. Read `packaging/release-notes-prompt.md` and follow it exactly: the same
   sections, the same rules, nothing invented, and the "never VST2" rule.
2. For the commit range, start at the **last promoted** release, not the
   previous tag. A user upgrading from the current Latest also gets every
   change in a skipped pre-release. If the range covers one, say so in a short
   line under Highlights.
3. Read each commit's PR (`gh pr view <n>`), not just its subject, when the
   subject alone doesn't say what changed for a player. Drop the version-bump
   commit and anything with no user-visible effect, or fold it into
   "Under the hood".
4. Write the draft to the scratchpad and show it to the user. Once they're
   happy with it, apply it, **always with both flags**:

   ```sh
   gh release edit vX.Y.Z --notes-file <path> --prerelease --latest=false
   gh release list --limit 3 --json tagName,isLatest,isPrerelease
   ```

   A bare `gh release edit --notes-file` (gh 2.107) cleared the pre-release
   flag and made v0.1.16 Latest, promoting untested builds. If the list shows
   `isPrerelease` false or `isLatest` true for vX.Y.Z, restore it at once
   (`gh api -X PATCH repos/60cycle/plectrify/releases/<id> -F prerelease=true
   -f make_latest=false`, then `-f make_latest=true` on the current Latest's
   release) and tell the user. Promotion never touches the notes, so what you
   write here is what ships.
5. Redraft the **pre-release post** from the applied notes (see *Discord
   drafts*), show it, and copy it to the clipboard.

**Check the live catalogue:** `pnpm --dir packaging verify-live`. If it fails,
promoting is pointless until it passes: the release can be fine while the
Packages panel is empty on every user's machine.

**Playtest.** Only the user can do this. Ask them to install each platform's
build from the pre-release and play through it. List what changed in this
release so they know what to try first. You can install and launch the Linux
`.deb` on this machine if they want help with that, but their go-ahead is still
the sign-off. Wait until they say every build checks out. "Looks fine" about a
single platform doesn't cover the other two.

## 4. Promote

Promotion can't be undone. Before you ask, confirm all of this:

- The pre-release has every asset (step 2).
- The notes have been rewritten and applied.
- `verify-live` passed.
- The user has said they tested every platform.

Then ask, in a paragraph of its own:

> Promote vX.Y.Z to latest? This can't be undone: the download buttons, the
> in-app Windows update and every Linux install's APT source move to it
> immediately, and the version is frozen from then on.

On an explicit yes:

```sh
gh workflow run promote.yml --ref main -f version=X.Y.Z
gh run watch <id> --exit-status
gh release list --limit 3 --json tagName,isLatest,isPrerelease   # vX.Y.Z: isLatest true, isPrerelease false
```

If the user later finds a bug in a promoted version, the fix is a new version,
never an edit to this one.

## 5. Announce on Discord

Draft the post from the template in RELEASING.md step 5, working from the
**corrected** notes. Follow its rules exactly:

- At most five bullets, in a player's words, with no chores or refactors.
- Keep the post under 2000 characters. Count them and report the count.
- The bare release link goes first; every other link goes in angle brackets.
- Never write "VST2", and don't lead with older plugins.
- Leave out "VST3" and "ASIO" entirely.

Show the post as one fenced block with its count. Once Promote has finished
and the release is Latest, post it through the webhook (see *Discord drafts*)
and report the message id; without a webhook, copy it to the clipboard for the
user to post.

## Never

- Run `pnpm release` or `scripts/release*.ts` locally, or push a `v*` tag by
  hand. The workflow owns tags.
- Delete a release or tag, or force-push, unless the user explicitly asks for
  that.
- Set `version` to anything but what `VERSION` on `main` says. The scripts
  reject a mismatch anyway.
- Promote a release because someone tested "most of" the builds.
