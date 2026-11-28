# Dexerion TODO

Goal: add useful scTerra features without increasing startup, memory or install costs unnecessarily. Keep AI and VPN feature work out of scope. Work only in the Dexerion fork.

## UI and platform compatibility

- [ ] Land the sidebar fix: keep it open while hovered, focused or being dragged; cancel stray hover; resize the page once per transition. The prototype and timing tests are ready for review.
- [ ] Land sidebar settings for auto-expand, always expanded and compact modes; width; hover/close delays; and optional timer and task sections.
- [ ] Improve keyboard and focus behavior for the browser menu, find bar and command palette. Resolve the failed Find in Page desktop test in [PR #1](https://github.com/Chibbit-99/Dexerion_Source/pull/1) before merging.
- [ ] Pass real Electron desktop tests on Windows and Ubuntu. Cover sidebar settings persistence, hover, keyboard, drag, rapid pointer crossings and narrow windows.
- [ ] Install and test the actual Debian/Ubuntu `.deb` and Windows installer. Check first launch, default-browser integration, update and uninstall behavior, and profile preservation.
- [ ] Measure cold start, idle RAM, RAM with 1 and 10 tabs, and packaged disk size against the previous build on both platforms. Add measured regression limits.
- [ ] Check High DPI, light/dark, low screen resolutions, and native dialogs on both platforms.

## Remaining non-AI, non-VPN scTerra parity

- [ ] Private windows and isolated containers; verify profile isolation.
- [ ] Workspaces, split view, pinned tabs, multi-select and better tab session/restore behavior.
- [ ] Nested bookmark folders, bookmark-all, duplicate cleanup and direct browser-profile import.
- [ ] Site settings for popups, autoplay, notifications, storage and other permissions.
- [ ] Remaining navigation, PDF/reading, download, toolbar, library and settings features in the [parity notes](https://github.com/Chibbit-99/Dexerion_Source/blob/dexerion/browser-parity/BROWSER-PARITY.md).

Use existing dependencies and avoid waking hidden tabs unnecessarily. Keep PRs small and verify the exact commit on both platforms before merging code changes.
