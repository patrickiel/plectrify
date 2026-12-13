# Testing the in-app update on macOS

How to exercise the macOS self-update path by hand (AGENTS.md → *Updating*;
the Windows twin is [`../windows/UPDATE-TESTING.md`](../windows/UPDATE-TESTING.md)).
The engine only ever installs a version **newer** than the one running, so the
recipe makes a Debug app believe it is old and points it at a local folder that
stands in for the GitHub release.

## 0. The design assumption, checked first

The whole flow rests on one claim: a pkg that Plectrify downloaded itself
carries no `com.apple.quarantine` attribute, and `installer -pkg … -target /`
run as root makes no Gatekeeper assessment, so the unsigned, un-notarized pkg
installs without the Open Anyway step. Two checks, each a minute:

```sh
# a) the CLI installs the Preview pkg as-is (quarantine stripped by cp -X,
#    exactly as the root job does it)
cp -X ~/Downloads/Plectrify-macos-arm64.pkg /tmp/u.pkg
sudo installer -pkg /tmp/u.pkg -target /        # must end "The install was successful."

# b) during step 2 below, while the password prompt is up:
xattr ~/Library/Caches/Plectrify/updates/*.pkg  # must not list com.apple.quarantine
```

If (a) is refused, nothing below can work and the issue's premise is wrong.

## 1. The in-app flow, end to end

Take `Plectrify-macos-arm64.pkg` from the Preview workflow (Actions → Preview →
the run for the PR → the `plectrify-macos-arm64-…` artifact). A Debug build
honours `PLECTRIFY_UPDATE_BASE_URL`; a shipped build has no such override.

```sh
# a) a folder holding the pkg and a manifest naming it
mkdir -p /tmp/plectrify-update-test && cd /tmp/plectrify-update-test
cp ~/Downloads/Plectrify-macos-arm64.pkg .
hash=$(shasum -a 256 Plectrify-macos-arm64.pkg | cut -d ' ' -f 1)
printf '{ "version": "0.1.99", "platform": "macos-arm64", "installer": "Plectrify-macos-arm64.pkg", "sha256": "%s" }\n' "$hash" > release-manifest-macos.json
python3 -m http.server 8765      # sends Content-Length

# b) in the repo, in another terminal: an "old" Debug app pointed at the folder
echo 0.1.0 > VERSION
PLECTRIFY_UPDATE_BASE_URL=http://127.0.0.1:8765/ pnpm app
```

The manifest's `version` must be above `VERSION`; the pkg's own version does
not matter. Expected:

1. The start-up notice says a newer Plectrify is available (the GitHub API's
   answer), and the About panel shows an *Install* row.
2. **Install update** → progress bar → "Verifying the download…" → "Waiting
   for your administrator password…" → the system password dialog, reading
   "Plectrify wants to install version 0.1.99." → "Installing… Plectrify will
   close and reopen in a moment." → the Debug app quits → after the
   installation (tens of seconds, nothing on screen meanwhile)
   `/Applications/Plectrify.app` opens.
3. The app that opened is the **new** bundle and runs as **you**, not root:
   About shows the pkg's version, and `ps -o user,command -p $(pgrep -x Plectrify)`
   names your account. `/var/log/install.log` has the installation.
4. `~/Library/Caches/Plectrify/updates` is empty again after the next launch
   of a build that has this change.

Afterwards: `git checkout -- VERSION`.

Variants worth one run each:

- **Cancel the password dialog.** The notice returns to the plain offer — not
  an error — and the app keeps running.
- **Leave the dialog alone for three minutes.** The app withdraws it and
  reports the launch failure with the browser download beside it.
- **A DAW holding the plugin.** Open a DAW with Plectrify on a track, then
  click Install: refused with the "close that app" sentence.
- **A tampered download.** While the password dialog is up, append a byte to
  the pkg in `~/Library/Caches/Plectrify/updates`, then enter the password:
  the root job's own hash check refuses the copy, nothing is installed, and
  the old version reopens.
- **Launch Services.** With an older Plectrify in `/Applications` before the
  run, confirm the reopened app is the new one (the issue's open point on the
  Launch Services cache): `open` is given the bundle's path, and `installer`
  registers what it installs.

## What the root job does

`update::macInstallScript()` in `Source/update/UpdateManifest.cpp`, started
detached as root by osascript once the password is given: wait (at most a
minute) for the app's process to exit, copy the pkg into a fresh
`/tmp/plectrify-update.XXXXXX` with `cp -X`, re-hash the copy against the
manifest's SHA-256, `installer -pkg … -target /`, remove the copy, and reopen
`/Applications/Plectrify.app` with `launchctl asuser <uid> sudo -u '#<uid>' open`
— whether the install succeeded or not, so the player is never left with no
app.
