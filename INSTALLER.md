# Installer download

The original upstream Windows installer is hosted as a GitHub Release asset because it (124.8 MiB)
exceeds GitHub's 100 MiB limit for files stored directly in Git.

- **Download:** [Main_Exe_Dexerion.exe](https://github.com/DarrelX4739/Dexerion_Source/releases/download/v1.0.0/Main_Exe_Dexerion.exe)
- **Expected hashes:** [`installer/FINAL_HASHES.txt`](installer/FINAL_HASHES.txt)

The original installer file remains on the local machine; only this link and the
hash file are stored in the repository. This historical download does not include the changes on Dexerion’s current branch.

## Build and verify installers without publishing

Open **Actions → Build installers and optionally publish → Run workflow**,
select the branch to test, and enter a version such as `1.2.3`. Leave
**Publish a GitHub Release and create its tag** unchecked. Packaging pull
requests also run in this mode automatically. Neither path creates a tag or
release. Download the Windows NSIS installer and Linux `.deb`/AppImage from
the run’s **Artifacts** section; they expire after seven days. The build job
summary records each file’s size and SHA-256 checksum.

The CI smoke test installs the Windows NSIS and Linux `.deb` packages and
runs the sidebar test against the installed application using a throwaway
profile. The Ubuntu job uses the installed desktop entry to open local test
links on first launch and while Dexerion is running. The installed Linux entry
declares HTTP and HTTPS handlers so Dexerion can be selected in your system’s
Default Applications settings. The test uses Xvfb; selecting it in a GNOME or
KDE session, AppImage launch, update, and uninstall are separate checks.

## Publish a release (manual opt-in)

When the packages are ready for distribution, run the workflow from the
release branch, enter an unused version, and explicitly enable the publish
option. Only a manual run with this option and successful package checks
creates and publishes a GitHub Release. The release is tagged at the selected
source commit and contains the Windows NSIS installer, both Linux packages,
and `SHA256SUMS.txt`.

### Test versions and prereleases

An optional leading `v` is accepted; release tags always have one. A suffix can
start with `_` or `-`, followed by dot-separated identifiers containing letters,
numbers, or hyphens. Core version numbers and purely numeric suffix identifiers
must not have leading zeros. Spaces, additional underscores, and `+` build
metadata are not supported.

For example, entering `v1.0.0_buildtest` produces:

- Release tag/title: `v1.0.0_buildtest` / `Dexerion v1.0.0_buildtest`.
- Embedded application version: `1.0.0-buildtest` (valid SemVer for packaging).
- Linux packages: `Dexerion-1.0.0-buildtest-x64.AppImage` and
  `Dexerion-1.0.0-buildtest-x64.deb`; the Windows filename stays unchanged.
- A GitHub **prerelease**, explicitly not marked as the latest stable release.

Hyphenated suffixes such as `v1.0.0-beta.1` also produce prereleases. Unsuffixed
versions continue to produce normal releases. Tags retain the chosen suffix
separator, so `_buildtest` and `-buildtest` are distinct tags even though they map
to the same package version; use one spelling consistently to avoid duplicates.

The package version is embedded in the built application using a temporary CI
configuration; no source files, package manifests, lockfiles, or existing builder
settings are committed or modified by the workflow. Build artifacts are also kept
on the workflow run for seven days. Release assets remain on the GitHub Release.
The upstream `v1.0.0` download and historical hash file above are not updated.

Publishing uses the automatic `GITHUB_TOKEN`; no personal access token or signing
secret is required. The release job requests `contents: write` (repository or
organization policies must allow it). Builds are **unsigned** and may trigger
Windows SmartScreen warnings. Linux packaging does not certify Linux runtime
compatibility; test the packages on your target distributions before distribution.
For an AppImage, make it executable with `chmod +x Dexerion-*.AppImage` before
launching; the host may also require FUSE support.

## Linux / Kubuntu launch compatibility

The release workflow adds a Linux-only launcher **outside the application
archive**. It does not edit application source, patch JavaScript during the
build, or change the contents of `app.asar`. The original native executable is
preserved as `dexerion-bin`; the `dexerion` entry point launches it with the
original arguments.

On a Wayland session with XWayland available (`DISPLAY` is set), the launcher
adds `--ozone-platform=x11`. This is a packaging-level workaround for KDE/KWin
focus and positioning differences affecting Electron's separate suggestion
windows. Native X11 sessions and Wayland sessions without XWayland retain the
original backend selection. Windows packaging is unchanged. Sandboxing and GPU
acceleration are not disabled.

An explicit `--ozone-platform=wayland`, `--ozone-platform=x11`, or
`--ozone-platform=auto` argument overrides this default. Close all running
Dexerion instances before comparing backends; an existing instance retains its
original backend.

A new AppImage or Debian package must be built from a branch containing this
workflow change to include the launcher. Existing downloads do not change. To
test the same workaround with an existing AppImage on Kubuntu with XWayland:

```sh
./Dexerion-VERSION-x64.AppImage --ozone-platform=x11
```

Launcher tests run in the Linux release job and can also be run from the root:

```sh
node --test .github/packaging/linux-launcher.test.cjs
```

These tests check backend selection, argument forwarding, symlink launches,
exit status, and preservation of the native executable and application archive.
They do not replace testing the resulting AppImage on a Kubuntu desktop; the
reported popup behavior has not been reproduced in this build environment.

Assets are uploaded to a draft before the release is published. If publishing
fails after draft creation, check the draft and its assets before publishing it
manually, or delete the draft and any tag it created before retrying that version.
