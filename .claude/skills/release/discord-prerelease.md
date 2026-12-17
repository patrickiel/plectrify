# Discord post: pre-release up for testing

Posted once the pre-release has every asset and its notes are rewritten
(end of step 3's notes work), to ask players to try it before Promote. The
release post (step 5) uses the template in RELEASING.md instead.

```md
https://github.com/60cycle/plectrify/releases/tag/vX.Y.Z

**Plectrify X.Y.Z pre-release is up for testing**

- **Change:** what the player can do now.
- **Change:** name the OS if it only applies to one.

It's a pre-release, so download it from the link above. Please report anything odd.
```

Rules, the same as the release post's:

- The bare release link goes first, so it unfurls into a preview. There are no
  other links: the download buttons on plectrify.com still serve the previous
  version, which is why the post sends people to the release page.
- At most five bullets, each a bold short name and a colon, then what a player
  can now do. Leave out chores, refactors and internal fixes.
- Work from the rewritten release notes, not the commit subjects.
- Stay under Discord's 2000-character limit; count and report it.
- Never write "VST2", refer to older plugins by file extension, and don't lead
  with them. Leave out "VST3" and "ASIO" entirely.

Example (0.1.9):

```md
https://github.com/patrickiel/plectrify/releases/tag/v0.1.9

**Plectrify 0.1.9 pre-release is up for testing**

- **Safer plugin scans:** a crashing plugin is skipped instead of taking Plectrify down.
- **One-click updates on Windows:** the update notice now installs the new version itself.
- **Hide plugins** from the drawer in Settings.
- **TONE3000:** the tone template remembers its knob settings.

It's a pre-release, so download it from the link above. Please report anything odd.
```
