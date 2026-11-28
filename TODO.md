# Dexerion TODO

Goal: add useful scTerra features without increasing startup, memory or install costs unnecessarily. Keep AI and VPN feature work out of scope. Keep existing AI functionality and fix regressions when needed, but do not add new AI features. Work only in the Dexerion fork.

## UI and platform compatibility

- [x] Land the sidebar fix: keep it open while hovered, focused or being dragged; cancel stray hover; resize the page once per transition. Merged in [PR #3](https://github.com/Chibbit-99/Dexerion_Source/pull/3).
- [x] Land sidebar settings for auto-expand, always expanded and compact modes; width; hover/close delays; and optional timer and task sections.
- [ ] Improve keyboard and focus behavior for the browser menu, find bar and command palette. Resolve the failed Find in Page desktop test in [PR #1](https://github.com/Chibbit-99/Dexerion_Source/pull/1) before merging.
- [x] Pass Electron sidebar tests for pinning, mode and width preferences, hover and persistence on Windows and Ubuntu 24.04. See the [desktop run](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46092108231).
- [ ] Verify keyboard and drag behavior, rapid pointer crossings, touch, and narrow windows manually on Windows, Ubuntu and Debian.
- [ ] Continue the scTerra-inspired UI pass for navigation, menus, library and Settings. Use clean hierarchy and familiar placement, while retaining Dexerion’s accent, type, icons and branding.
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
