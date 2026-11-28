// Single source for the browser menu and for command palette action titles.
// This is literal application markup only; dynamic labels are set with textContent.
const optionsMenuMarkup = `<div id="dmenu" role="menu" aria-label="Dexerion options">
  <div class="mgroup">
    <div class="mlabel">Account</div>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="accounts"><span class="ic"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.6"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/></svg></span><span class="tx" id="dmenu-acc">Account</span><kbd>switch</kbd></button>
  </div>
  <div class="mgroup">
    <div class="mlabel">Tabs &amp; windows</div>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="new-tab"><span class="ic"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></span><span class="tx">New tab</span><kbd>Ctrl T</kbd></button>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="new-window"><span class="ic"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><rect x="3" y="5" width="12" height="14" rx="2"/><path d="M9 3h10a2 2 0 0 1 2 2v10"/></svg></span><span class="tx">New window</span><kbd>Ctrl N</kbd></button>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="new-private-window"><span class="ic"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Zm7 0a3 3 0 1 0 6 0 3 3 0 0 0-6 0Z"/></svg></span><span class="tx">New private window</span><kbd>Ctrl ⇧ P</kbd></button>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="reopen-tab"><span class="ic"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10a8 8 0 1 1 1.6 6"/><path d="M4 4v6h6"/></svg></span><span class="tx">Reopen closed tab</span><kbd>Ctrl ⇧ T</kbd></button>
  </div>
  <div class="mgroup">
    <div class="mlabel">Library</div>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="bookmarks"><span class="ic"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="m12 4 2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.5-4.8 2.5.9-5.4L4.2 9.7l5.4-.8z"/></svg></span><span class="tx">Bookmarks</span></button>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="bookmark-all-tabs"><span class="ic" aria-hidden="true">☆</span><span class="tx">Bookmark all tabs</span><kbd>Ctrl Shift D</kbd></button>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="history"><span class="ic"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 8v4.4l3 1.8"/></svg></span><span class="tx">History</span></button>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="downloads"><span class="ic"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v10M8 10.5l4 4 4-4"/><path d="M5 19h14"/></svg></span><span class="tx">Downloads</span></button>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="extensions"><span class="ic"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="M10 4.5a2 2 0 1 1 4 0V6h2.5a2 2 0 1 1 0 4H16v3.5a2 2 0 1 1-4 0V13H9.5a2 2 0 1 1 0-4H10z"/></svg></span><span class="tx">Extensions</span></button>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="settings"><span class="ic"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 3v2.2M12 18.8V21M21 12h-2.2M5.2 12H3M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6M18.4 18.4l-1.6-1.6M7.2 7.2 5.6 5.6"/></svg></span><span class="tx">Settings</span></button>
  </div>
  <div class="mgroup"><div class="mlabel">Browser tools</div>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="find-page"><span class="ic" aria-hidden="true">⌕</span><span class="tx">Find in page</span><kbd>Ctrl F</kbd></button>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="tab-search"><span class="ic" aria-hidden="true">⌕</span><span class="tx">Tab search</span><kbd>Ctrl ⇧ E</kbd></button>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="command-palette"><span class="ic" aria-hidden="true">⌘</span><span class="tx">Command palette</span><kbd>Ctrl K</kbd></button>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="reader"><span class="ic" aria-hidden="true">¶</span><span class="tx">Reader view</span><kbd>F9</kbd></button>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="save-reading"><span class="ic" aria-hidden="true">＋</span><span class="tx">Save to reading list</span></button>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="reading"><span class="ic" aria-hidden="true">▤</span><span class="tx">Reading list</span></button>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="privacy"><span class="ic" aria-hidden="true">◈</span><span class="tx">Privacy controls</span></button>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="site-autoplay"><span class="ic" aria-hidden="true">▷</span><span class="tx">Autoplay for this site</span></button>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="json-view"><span class="ic" aria-hidden="true">{ }</span><span class="tx">View JSON tree</span></button>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="print"><span class="ic" aria-hidden="true">▧</span><span class="tx">Print page</span><kbd>Ctrl P</kbd></button>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="save-page"><span class="ic" aria-hidden="true">↓</span><span class="tx">Save page as HTML or MHTML</span><kbd>Ctrl S</kbd></button>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="picture-in-picture"><span class="ic" aria-hidden="true">▣</span><span class="tx">Picture-in-picture</span></button>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="zoom-in"><span class="ic" aria-hidden="true">＋</span><span class="tx">Zoom in</span><kbd>Ctrl +</kbd></button>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="zoom-out"><span class="ic" aria-hidden="true">−</span><span class="tx">Zoom out</span><kbd>Ctrl −</kbd></button>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="zoom-reset"><span class="ic" aria-hidden="true">◎</span><span class="tx">Reset zoom</span><kbd>Ctrl 0</kbd></button>
    <button role="menuitem" tabindex="-1" class="mitem" data-m="fullscreen"><span class="ic" aria-hidden="true">⛶</span><span class="tx">Toggle full screen</span><kbd>F11</kbd></button>
  </div>
  <div class="mfoot"><span class="mdot"></span><span>Dexerion V1</span><button type="button" role="menuitem" tabindex="-1" data-m="about" class="about-link">About</button></div>
</div>`;
