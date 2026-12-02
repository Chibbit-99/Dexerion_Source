# Dexerion browser parity

Reference: [scTerra 1.0.2 release and acceptance tests](https://github.com/sc-simpledev/scBrowser/tree/v1.0.2). This is an independent Dexerion implementation. No scTerra code is reused. VPN is out of scope. Optional Dexi improvements are tracked separately and are not counted as shipped until verified.

## Implemented and verified slices

| Tool | Where to find it |
| --- | --- |
| Sidebar tools | Settings → Sidebar, or the gear on the tab sidebar. Enable Focus timer, Tasks, Quick notes, Calculator, Unit converter, Stopwatch, World clock, Dice and coin, Text tools, or Now Playing. Pick Inline or Icon / popup. No tools are enabled by default. |
| Now Playing | Enable in Sidebar settings. Switch to or mute/unmute audible tabs in the current normal window without monitoring audio when the tool is hidden. No play/pause control yet. |
| Saved passwords | Dexerion asks before saving protected credentials in the current profile. On an eligible sign-in page it fills an exact-origin match or lets you choose among several. Private windows do not use or save profile credentials. |
| Two-step saved logins | Click a clearly marked sign-in field to choose **Fill username**, submit the site form yourself, then choose **Fill password** on the verified same-tab and same-origin second page. No automatic submit or standalone password-only autofill. |
| Private windows | Browser menu or Ctrl+Shift+P. In-memory tabs, cookies and site storage stay separate from normal browsing. No saved passwords, other profile tools, downloads, or anonymity promise. |
| Quick setup tour | Opens once for unseen profiles; replay from Settings. Preview appearance and choose optional sidebar tools. |
| Workspaces | Sidebar → Workspaces. Name, switch, rename, or remove a workspace. Ordinary tabs can move by right-click, while pinned tabs stay visible throughout the window. Restoring a session does not start hidden tabs. |
| Tab multi-select | Ctrl-click toggles visible ordinary tabs; Shift-click selects a range. The sidebar actions bookmark or move selected tabs without waking a hidden workspace. Pinned tabs and bulk closing are excluded. |
| Split view | Right-click an already-loaded tab in the current workspace and choose **Split with current tab**. Click either pane to focus it. The toolbar pane indicator exits to one view without closing tabs. Split does not persist across restart. |
| Persistent tab pins | Expand the tab sidebar and use the pin beside a tab, or right-click the tab. |
| Find in page with match counts and previous/next | Ctrl+F; Enter / Shift+Enter navigate matches |
| Command palette and tab search by title or address, including other windows in the same account | Ctrl+K and Ctrl+Shift+E |
| Address shortcuts | Settings → Search → Address shortcuts. Add a profile-specific `!docs` to open a saved URL or `!find words` to search a chosen site. Matching suggestions stay local until submitted. No entries are enabled by default, and ordinary typing, URLs, and private windows are unchanged. |
| Local Settings section search | Settings → Search settings. Type section names or keywords, such as `sidebar animation` or `accent`. Matching cards remain usable. `/` focuses search outside a text field; Escape clears it. Queries are never saved or sent anywhere. Individual-row matching remains separate. |
| Download routing by website or file type | Settings → Downloads. Add up to 20 optional rules per account and choose each folder with the native picker. The first match wins. Website rules match the initiating site or final file host, including subdomains. Unmatched files and unavailable destinations use the usual folder. Normal download history is still shared; private windows still deny downloads. |
| JSON tree | Open a JSON response normally, then Browser menu → View JSON tree. Fold branches in the current tab, see the unchanged text Chromium was displaying with **Raw**, or return to Chromium’s controls with **Original page**. If Chromium’s built-in Pretty print was enabled, turn it off before opening the tree to inspect the original spellings. Oversized, deeply nested, ambiguous or invalid responses stay as they are. Nothing is re-fetched. |
| Text-only Reader View, in the current tab | F9; F9 again or Back returns to the source. Reader preferences for size, spacing, width and appearance are saved per account. **System at launch** uses the OS preference at startup. Settings → Reader appearance can import or export only the current profile’s style choices through a native file dialog. |
| Per-account Reading List with local search, unread counts and explicit resume | Browser menu → Save to reading list / Reading list. Search by title or address and combine it with All, Unread or Read. Typing filters the current profile’s saved entries without a network lookup. Re-save an ordinary article partway down to store a position in that profile. Choose **Resume** to reopen the saved position; the title link still opens normally. No background or private-window position tracking. |
| Tracking protection and HTTPS-only browsing, with exact hostname exceptions | Browser menu → Privacy controls; both are opt-in |
| Block pop-up windows for one site | Browser menu → Privacy controls → Site pop-ups. Applies to the exact scheme, hostname and port of the top-level opener in this profile. Links that normally open a tab, other profiles and private windows keep their existing behavior. Blocking can stop a sign-in window; **Use default** reverses the rule. |
| Autoplay preferences | Privacy controls → Autoplay, or browser menu → Autoplay for this site. Default and exact-host exceptions hold audible HTML media until interaction on ordinary top-level pages; frames and Web Audio are not covered. |
| Bookmark all tabs | Ctrl+Shift+D, browser menu, command palette or tab context menu. Saves unique web URLs from the current window into a dated folder in the current account’s Bookmarks. |
| Bookmark HTML import and export | Bookmarks page; imports and exports nested Netscape HTML folders and toolbar placement, without moving existing bookmarks or adding duplicate URLs. The bookmarks bar can open native nested folder menus, with a shortcut to manage each folder in the Library. Direct browser-profile import remains separate. |
| Page zoom, print, fullscreen, and HTML or MHTML save | Browser menu and standard shortcuts |
| Picture-in-picture for supported top-level videos | Browser menu → Picture-in-picture |

Address shortcuts and single-rule download routing were [verified in installed builds](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46151191595) on Windows, Ubuntu 24.04, and Debian 12 ([PR #78](https://github.com/Chibbit-99/Dexerion_Source/pull/78)).

These changes avoid new runtime dependencies or persistent background services. Features like split view reuse existing tab renderers rather than creating another duplicate view. The palette searches tab metadata only, so it does not wake sleeping tabs. Reader extracts a bounded text snapshot on request and uses Dexerion's existing vendored Readability. Snapshots are kept only in memory (up to 25), and restore uses the original URL when it is still available. Tracking uses a small built-in list, not a comprehensive ad-blocking engine. No RAM, startup, or installer-size improvement is claimed without measurement.

scTerra offers an opt-in focus timer in its tabs/toolbar settings and adapts it to the available layout. Dexerion independently extends that idea to multiple tools and defaults the tool dock to empty.

Multiple extension-based download rules were verified on Windows, Ubuntu 24.04, and Debian 12 in [desktop](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46725671109) and [installed](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46725671182) builds ([PR #126](https://github.com/Chibbit-99/Dexerion_Source/pull/126)). Existing single rules are kept; users can replace or remove one rule without changing the others.

Website rules and user-controlled rule order were verified on Windows, Ubuntu 24.04, and Debian 12 in [desktop](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46768854690) and [installed](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46768854613) builds ([PR #129](https://github.com/Chibbit-99/Dexerion_Source/pull/129)).

Keyboard selection remains stable through late additions to the address suggestions. [#131](https://github.com/Chibbit-99/Dexerion_Source/pull/131) verified the delayed-packet case with a loopback search sentinel in the [desktop](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46774093164) and [installed](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46774093178) apps on Windows, Ubuntu and Debian.

## Remaining gaps

This is not full scTerra parity. Areas still needing implementation or behavior-by-behavior verification against the reference:

- **Windows and tabs:** reusable isolated containers, scheduling, adjustable or persistent split pairs, a horizontal tab strip, recency switching, tab snooze/archive, tab trees, thumbnail hover cards, session navigation-stack restore, and tab search within page text.
- **Navigation and reading:** shortcut customization, link hints, link previews, installed web apps, automatic reading-position tracking, native PDF reader parity, highlights, and page monitoring.
- **Library and settings:** cleanup of existing bookmark duplicates, direct browser-profile import (including history), separate normal-account download history, new-tab widget parity, toolbar customization, general settings import/export and reset, encrypted sync, and account/profile behavior parity.
- **Privacy and platform:** tracker statistics by site, cosmetic filtering, Global Privacy Control, popup exceptions beyond blocking separate windows, embedded and Web Audio autoplay, notification and site-data controls, cookie-banner rejection, same-document sign-in saving, native playback controls, two-factor codes, update/rollback UX, release testing and macOS packaging.

The known intermittent black screen that can occur without opening a menu remains tracked in [TODO.md](TODO.md). A passing synthetic test does not identify that cause.

Dexerion already has multiple browsing windows and accounts, vertical tabs, grouped tabs, session restore, bookmarks and history, download management, extension handling, memory saver, screenshots, and focus timers. These are not assumed equivalent in every detail.

## Validation

From `code/build`:

```sh
npm ci
node --test scripts/test-browser-parity.js
npx playwright test e2e/browser-parity.spec.js
```

The desktop test uses a throwaway profile and a local fixture. It needs a graphical display and an environment that permits Electron's local Unix sockets.
