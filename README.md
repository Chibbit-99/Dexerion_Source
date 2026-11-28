# Dexerion V1 — standalone Chromium desktop browser (Windows)

Real, functional browser built from scratch on embedded Chromium (Electron).
Owns its windows, tabs (`WebContentsView` per tab), profile, and extension
engine. No external Chrome/Edge involved.

## Run (dev)

```powershell
npm install
npm start
```

## Window controls

On Windows and Linux, the top strip uses Dexerion's theme with your desktop's
native window controls. Drag or double-click the strip as you would the system
titlebar. If your desktop hides a caption button, press Alt to reach the
**Window** menu. To switch back to the system titlebar, launch with
`--native-titlebar` (e.g. `dexerion --native-titlebar` on Linux).

## Tab workspaces

Open **Workspaces** in the sidebar to name a workspace or switch to an existing
one. Right-click an ordinary tab and choose **Move to workspace**. Pinned tabs
stay visible in every workspace in that window, and tab search can find tabs
across workspaces. Open the **⋯** next to a named workspace to rename or remove
it. Removing a workspace moves all its tabs and groups to **Main** without
closing anything. Workspaces follow each normal window when restoring your
session; they do not share data with private windows.

## Select several tabs

Ctrl-click to select or deselect tabs, or Shift-click to select a range.
On the keyboard, focus a tab and use Ctrl+Space to toggle it or Shift+Space to
select a range. Use the sidebar's selection actions to bookmark those pages or
choose and confirm a destination workspace. Escape or a normal tab click
clears the selection. Pins and tabs in collapsed groups are not included.

## Split view

Open both tabs once, then right-click the other tab in your current workspace
and choose **Split with current tab**. Click either pane to make it the toolbar
and keyboard target. The toolbar shows which pane is focused; click that button
to return to one pane without closing either tab. Split view is not restored
after a restart and ends when you choose a different tab or workspace.

## Reader view

Press **F9** on an article to enter Reader view, and again to return to the
original page. The reader lets you adjust text size, line spacing, page width
and its own light or dark colors. **System at launch** uses the desktop's
appearance when Dexerion started. These choices are saved separately for each
normal account and do not change the browser's theme.

## Self-test (automated, needs a display + network)

```powershell
node scripts/smoke.js
npx electron . --no-sandbox --run-selftest
```

Covers: unpacked MV3 load, background SW, content-script injection,
`storage`, navigation, history, bookmarks, session persistence,
disable/re-enable/reload/remove.

## Package (Windows)

```powershell
npm run dist:win
```

Produces `dist\win-unpacked\Dexerion.exe` and `dist\Dexerion-Setup-1.0.0.exe`
(NSIS installer: Start Menu entry, desktop shortcut, taskbar-pinnable,
per-user install, clean uninstall). Icon + new-tab branding use the supplied
`assets/logo.png` (see `src/main/branding.js` for the reskin point).

## Profile data

`%APPDATA%\Dexerion\` — settings, bookmarks, history, downloads, tabs, focus,
closed tabs, extensions. Restored on launch.

## Modes (focus)

Open `dexerion://modes` (toolbar lock button, or the overflow menu). Create a
**mode**: a name, a site list that either **allows only** those sites or
**blocks** them, and how it runs — either a **timer** (its own on/off switch, and
optionally a duration or “until turned off”) or a **time frame** (a daily from→to
window that repeats on the weekdays you pick, or just today). There is no `.ics`
import and no default mode: nothing is enforced until you create a mode. While a
mode is on, Dexerion enforces it across all tabs and accounts and shows a branded
`dexerion://blocked` page. Everything persists in `focus.json`.

## Docs

- `ARCHITECTURE.md` — tech evaluation + module map + future-AI hook point
- `EXTENSIONS.md` — extension support, Web Store flow, honest limitations
- `TESTLOG.md` — V1 verification record

Copyright (c) 2026 scSpace. All Rights Reserved.

This software and its source code are proprietary. No part of it may be copied,
modified, distributed, sublicensed or used to build other works without prior
written permission from the copyright holder.

Third-party components bundled with this software, remain
under their own licences.
