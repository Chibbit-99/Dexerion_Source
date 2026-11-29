# Dexerion TODO

Goal: add useful scTerra features without increasing startup, memory or install costs unnecessarily. Keep AI and VPN feature work out of scope. Keep existing AI functionality and fix regressions when needed, but do not add new AI features. Work only in the Dexerion fork.

## Hands-on test feedback

- [ ] Verify the upstream Nov 29 integration: compact and expanded group editing, Light/Dark/SC Teal, in-window searches, and artifact-only Windows/Linux installers. Preserve the fork’s opt-in tools, profile credential guards and manual-only publication.

Verified in [PR #26](https://github.com/Chibbit-99/Dexerion_Source/pull/26) on Windows, Ubuntu 24.04 and Debian 12: [desktop behaviour](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46117790721), [sidebar and bookmarks](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46117790706), and [installed packages](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46117790728).

- [x] Move sidebar settings into **Sidebar** in `dexerion://settings` and keep a direct shortcut from the tab rail. Include the tool placements and expansion settings.
- [x] Offer optional auto-expand animation, without repeated native page resizes. Respect reduced motion and keep animation off by default.
- [x] Replace the default system title bar with Dexerion-themed minimize, maximize/restore, and close controls on Linux and Windows. Keep dragging, keyboard window actions, and fullscreen working.
- [x] Move address-bar search suggestions into the same window instead of a separate native popup window.
- [x] Show the destination URL in the address bar after a search or navigation. Select the entire value on the first click into the field; allow normal caret placement and editing on subsequent clicks.
- [x] Keep loaded pages visible when opening or closing the three-dot menu. Verify real page pixels, page clicks and tab switching on Windows and Linux.
- [x] Give top-level network/certificate failures and stopped tab renderers an actionable recovery message without automatically replaying submissions. Verify explicit Retry/reload on Windows, Ubuntu, and Debian. Verified in [PR #29](https://github.com/Chibbit-99/Dexerion_Source/pull/29) with [desktop checks](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46118878967) and [installed packages](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46118878972).
- [x] Keep Stop available while a main-page request is waiting for its first response. Preserve the previous page, do not replay submissions, and show no warning for an already loaded page with a slow subresource. Verified in [PR #31](https://github.com/Chibbit-99/Dexerion_Source/pull/31), [desktop tests](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46119169675) and [installed packages](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46119169618).
- [ ] Investigate and fix black or failed loads **without opening any menu**. Check fresh navigation, tab switching, refresh and waking sleeping tabs. Distinguish a network or renderer failure from a loaded page whose view is hidden; keep this open until the reported symptom is reproduced and verified.
  - Desktop fixture: complete a held main-page response while a tab is detached, then switch back and refresh, with and without minimize/restore and with Adaptive GPU. [Native CI](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46123632563) and [runner desktop pixel comparison](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46124065090) passed on Windows, Ubuntu and Debian. These tests did not reproduce the intermittent report on the user’s machine.
- [ ] Give first-load HTTP no-content responses a clear outcome without masking real failures or treating Stop, downloads, or a previously loaded page as errors. [Probe #81](https://github.com/Chibbit-99/Dexerion_Source/pull/81) reproduced a blank new tab and a no-op Refresh for HTTP 204 in [installed tests](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46154194393) on Windows, Ubuntu and Debian. This is a separate reproducible edge case, not evidence for the intermittent black paint on a loaded page.
- [x] Add a clearly labeled Startup setting to disable the recurring Welcome page without disabling the first-run tour. Verify the preference after restarting on Windows, Ubuntu, and Debian.
- [x] Make the enabled bookmarks bar discoverable even when empty, and put newly starred web pages on it while enabled without moving existing bookmarks.

## Next after the bug fixes

- [x] Offer to save or update after a qualifying one-page sign-in, require consent, and use OS-protected storage within the active profile. Autofill only a single exact-origin match; do not autofill old entries using the legacy format. Verified in [desktop tests](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46122765333) and [installed packages](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46122765319) on Windows, Ubuntu and Debian, including refusal without a protected Linux keyring.
- [x] Offer a browser-chrome chooser for multiple protected, exact-origin saved logins. The choice fills but never submits or overwrites fields, and private windows cannot use it. [PR #42](https://github.com/Chibbit-99/Dexerion_Source/pull/42), verified on Windows, Ubuntu and Debian in [desktop](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46130999698) and [installed package](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46130999708) tests.
- [x] Explicit identifier-first autofill for clearly marked same-origin, full-document sign-ins. Confirm “Fill username,” use the site's Continue button, then confirm “Fill password” on the verified second page. A directly visited password-only form stays manual; ordinary two-field autofill is unchanged. [PR #59](https://github.com/Chibbit-99/Dexerion_Source/pull/59) verified real protected storage and profile/origin/private isolation in [desktop](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46137742199) and [installed](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46137742147) tests on Windows, Ubuntu and Debian.
- [ ] Extend saving to sign-ins without a new document. Do not infer success from a submit event. Consider a separate explicit standalone password-only re-auth affordance (no silent fills).

## UI and platform compatibility

- [x] Land the sidebar fix: keep it open while hovered, focused or being dragged; cancel stray hover; resize the page once per transition. Merged in [PR #3](https://github.com/Chibbit-99/Dexerion_Source/pull/3).
- [x] Land sidebar settings for auto-expand, always expanded and compact modes, width, and hover/close delays.
- [x] Start with an empty tool dock and offer opt-in sidebar mini apps with inline or icon/pop-up placement.
- [x] Verify Find in Page, including previous/next and typing a new query before pressing Enter. See [PR #1](https://github.com/Chibbit-99/Dexerion_Source/pull/1).
- [ ] Continue improving keyboard and focus behavior for the browser menu and command palette.
- [x] Pass Electron sidebar tests for pinning, mode and width preferences, hover and persistence on Windows and Ubuntu 24.04. See the [desktop run](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46092108231).
- [ ] Verify keyboard and drag behavior, rapid pointer crossings, touch, and narrow windows manually on Windows, Ubuntu and Debian.
- [x] Make Light/Dark mode and named/custom accent colours accessible, live and persistent. Add appearance checks to Windows, Ubuntu and Debian desktop/package CI.
- [ ] Continue the scTerra-inspired UI pass for navigation, menus, library and Settings. Use clean hierarchy and familiar placement, while retaining Dexerion’s accent, type, icons and branding.
- [x] Install and launch the actual Windows NSIS installer and `.deb` on Ubuntu 24.04 and Debian 12. The sidebar smoke test passed on all three in the [artifact-only installer run](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46100607206).
- [x] Verify that the Ubuntu package declares HTTP/HTTPS handling and opens local HTTP links through the installed desktop entry during startup and while already running. See the [packaging run](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46105358179).
- [x] Run the actual generated AppImage on Ubuntu and Debian using its non-FUSE extract-and-run fallback, with a throwaway profile and a real local URL. [PR #67](https://github.com/Chibbit-99/Dexerion_Source/pull/67), [installer run](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46141798523).
- [x] Verify upgrade from the checksum-pinned published preview to a newer, unpublished build on Windows NSIS, Ubuntu .deb and Debian .deb. A disposable default profile kept bookmarks, appearance and preferences after upgrade and uninstall/reinstall; a workspace created after upgrade also persisted. [PR #74](https://github.com/Chibbit-99/Dexerion_Source/pull/74), [lifecycle run](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46150049857).
- [ ] Verify real GNOME and KDE/Wayland integration and Windows default-app selection, mounted AppImage launch, and migration/retention for additional profile and installation configurations.
- [x] Record a paired Windows and Ubuntu baseline for fresh-profile startup, 1- and 10-tab memory, package/unpacked bytes, and profile growth. See [benchmark results](code/docs/optimisation/RESOURCE-BENCHMARK.md#first-measured-baseline).
- [x] Add mixed local tabs, a short idle checkpoint, warm profile restart and tab readiness to the Windows/Ubuntu resource benchmark. See the [mixed-tab results](code/docs/optimisation/RESOURCE-BENCHMARK.md#mixed-tab-runs-with-idle-and-warm-restarts).
- [x] Measure memory after the idle policy discards nine loaded background tabs and time one wake, with no changes to the app. See [sleep and wake results](code/docs/optimisation/RESOURCE-BENCHMARK.md#paired-background-tab-sleep-and-wake) on Windows and Ubuntu. Real elapsed idle scheduling is separate.
- [x] Measure warmed external-link launch by boot phase on Windows and Ubuntu. [Pre-Workspaces phase results](code/docs/optimisation/RESOURCE-BENCHMARK.md#startup-phase-probe) separate deferred dispatch from a Windows-only pre-profile budget.
- [x] Recheck dispatch timing with Workspaces on both runners. [The phase results](code/docs/optimisation/RESOURCE-BENCHMARK.md#check-after-workspaces) confirm the wait shifted before CLI dispatch, not after it.
- [ ] Measure bounded startup improvements without regressing external-link, session restore, or onboarding behavior.
- [x] Batch the Windows registration without changing defaults. [Paired startup results](code/docs/optimisation/RESOURCE-BENCHMARK.md#same-runtime-windows-registration-comparison) account for all 16 prior registry values and both Windows launch paths.
- [x] Recheck Windows registration on the combined build with split view and two-step credentials. [PR #61](https://github.com/Chibbit-99/Dexerion_Source/pull/61) preserved first and later URL/file handling and defaults. [Paired Windows measurement](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46138925158) and [all three installers](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46138925152) passed.
- [ ] Evaluate opening external links earlier without sacrificing session-restore correctness. Verify installed footprint and longer idle under a controlled workload, and set regression limits only once variation is known.
- [ ] Check High DPI, light/dark, low screen resolutions, and native dialogs on both platforms.

## First-run onboarding

- [x] Automatically show a short setup tour to every profile that has never seen it, including existing profiles. Remember completion or Skip so it does not reopen automatically; let people replay it from Settings.
- [x] Implement a three-step tour designed to take under one minute. It previews appearance, lets people opt into sidebar tools and choose Inline or Icon / popup, and introduces tab pins and shortcuts. See the [cross-platform desktop](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46115688397) and [installed package](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46115688355) runs.
- [ ] Manually time the full tour and review Light/Dark appearance, keyboard use, and small layouts on Windows and Linux. Automated tests cover a compact layout, focus movement, live light/dark preview, and Skip/replay across restarts.

## Browser features verified in the desktop app

- [x] Add profile-specific address shortcuts (`!docs` for a saved URL, `!find query` for a fixed search template). No defaults, background provider lookups for matches, or use from web pages/private windows. [PR #78](https://github.com/Chibbit-99/Dexerion_Source/pull/78) verified on [installed Windows, Ubuntu 24.04, and Debian 12](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46151191595).
- [x] Add an explicit, bounded JSON tree for already loaded top-level HTTP(S) JSON responses. Raw/Original keep Chromium’s exact displayed text; no request replay, automatic viewer, downloads, subframes or extra renderer. [PR #72](https://github.com/Chibbit-99/Dexerion_Source/pull/72) verified the [desktop](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46142826850) and [installed](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46142826887) cases on Windows, Ubuntu and Debian.
- [x] Verify Find in Page, Reader View and return to the original article, reading list, tab search, and privacy settings on Windows, Ubuntu 24.04 and Debian 12. See the [parity run](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46096573525).
- [x] Per-account Reader appearance (Light, Dark or System at launch, size, spacing and width) without running article scripts or saving reading history. [PR #72](https://github.com/Chibbit-99/Dexerion_Source/pull/72) verified native settings and isolation after restart on Windows, Ubuntu and Debian. Reading position remains separate.
- [x] Recheck the sidebar against the integrated browser changes on all three platforms. See the [sidebar run](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46096573513).
- [ ] Smoke-test the bookmark import/export dialogs, command palette, zoom, print, fullscreen, HTML/MHTML save, and picture-in-picture on the packaged builds.

## Remaining non-AI, non-VPN scTerra parity

- [x] Private Windows use temporary cookies and site storage, never enter normal history/sessions, and cannot use or save profile passwords. [PR #39](https://github.com/Chibbit-99/Dexerion_Source/pull/39), verified on Windows, Ubuntu and Debian in [desktop](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46129687684) and [installed package](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46129687654) tests.
- [ ] Add reusable isolated containers and verify that their sessions do not mix with normal or private sessions.
- [x] Pin individual tabs, save them across restarts, and preserve lazy background loading.
- [x] Name and switch workspaces, move ordinary tabs via the tab menu, keep pinned tabs in every workspace in the window, and preserve them on session restore without allocating hidden tab renderers at startup. [PR #48](https://github.com/Chibbit-99/Dexerion_Source/pull/48) verified [desktop](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46134200635) and [installed packages](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46134200694) on Windows, Ubuntu and Debian.
- [x] Rename workspaces and confirm removal to move tabs to Main without closing them or waking tabs in hidden workspaces. Verified restart, repeated switching and shared pins in [PR #54](https://github.com/Chibbit-99/Dexerion_Source/pull/54).
- [x] Offer fixed-width split view for two already-loaded tabs in one normal workspace. It reuses existing views, indicates the focused pane, exits without closing tabs, and keeps both pages painted beneath the menu. [PR #59](https://github.com/Chibbit-99/Dexerion_Source/pull/59) verified desktop and installed tests on Windows, Ubuntu and Debian.
- [ ] Evaluate adjustable or persistent split pairs after the pending tab-paint issue is understood. Further tab session/restore improvements remain separate.
- [x] Select multiple visible ordinary tabs by mouse or keyboard to bookmark or move them. Bulk move requires confirmation and does not wake dormant or destination tabs. Bulk close is out of scope. Verified in [PR #65](https://github.com/Chibbit-99/Dexerion_Source/pull/65) on Windows, Ubuntu and Debian in [desktop checks](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46139895638) and [installed tests](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46139895614).
- [x] Bookmark all tabs in the current window into a dated folder, skipping duplicate and already-bookmarked URLs.
- [x] Create, rename and move nested folders under Other bookmarks and organize links within them. Retain profile isolation and the existing bookmarks bar; HTML export preserves folder hierarchy. [PR #48](https://github.com/Chibbit-99/Dexerion_Source/pull/48) verified in the desktop and installed builds above.
- [x] Preserve nested folders, empty folders and toolbar placement in a Netscape HTML export/import round-trip. Keep the location of existing duplicate bookmarks. Verified the actual transfer from synthetic Chrome/Firefox exports and into a fresh Dexerion profile on [installed Windows, Ubuntu, and Debian](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46136219180) in [PR #54](https://github.com/Chibbit-99/Dexerion_Source/pull/54).
- [ ] Expand toolbar folder navigation beyond a shortcut to the Library, clean up existing duplicates, and support direct browser-profile import.
- [x] Top-level web page autoplay preferences with global defaults and exact-host exceptions. [PR #39](https://github.com/Chibbit-99/Dexerion_Source/pull/39), verified in the desktop and installed package tests above.
- [x] Block separate pop-up windows per exact top-level opener origin and profile; default and ordinary tab links are unchanged. Manage rules under Privacy controls → Site pop-ups. Verified exact origin/profile isolation, ordinary links, restart, and unchanged private behavior in [PR #65](https://github.com/Chibbit-99/Dexerion_Source/pull/65) on Windows, Ubuntu and Debian.
- [ ] Autoplay coverage beyond ordinary top-level HTML media (including cross-origin embeds and Web Audio); per-site storage controls.
- [ ] Per-site web notification controls. Do not override unrelated permissions just to install a notification rule. Electron 44.4.5 offers session-wide Boolean permission hooks without a delegate-to-default result and has distinct native clipboard, geolocation and MIDI behavior. Private Windows already deny permission requests; leave them untouched.
- [x] Add an opt-in Now Playing sidebar tool, inline or via an icon. It switches to or mutes/unmutes audible tabs in the current normal window and does not monitor audio when hidden. Verified in [sidebar desktop](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46130999794) and installed tests on Windows, Ubuntu and Debian.
- [ ] Evaluate native play/pause and richer media controls if they can be added without polling hidden tabs or injecting player scripts.
- [x] Add one optional file-extension routing rule per account, using a folder chosen through the native dialog. Preserve collision handling and fall back when the folder is unavailable or redirected. [PR #78](https://github.com/Chibbit-99/Dexerion_Source/pull/78) verified profile scope, persistence and fallback on [installed Windows, Ubuntu 24.04, and Debian 12](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46151191595).
- [ ] Evaluate multiple routing rules separately.
- [ ] Audit normal-account download history visibility separately: Downloads history is shared between normal accounts even when their file-type routing rules differ. Private windows still deny downloads.
- [ ] Remaining navigation, PDF/reading, download, toolbar, library and settings features in the [parity notes](BROWSER-PARITY.md).


## Later release work

- [ ] Add optional in-app updates from the fork’s versioned GitHub Releases. Verify update authenticity and checksums, distinguish stable from prerelease versions, preserve profiles, and support the installed package formats appropriately. Never overwrite the running app from a raw repository checkout.

Use existing dependencies and avoid waking hidden tabs unnecessarily. Keep PRs small and verify the exact commit on both platforms before merging code changes.
