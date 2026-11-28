// Application menu with Chrome-familiar accelerators.
const { BrowserWindow, Menu } = require('electron');

function buildAppMenu({ browser }) {
  const activeTab = (fn) => {
    const w = BrowserWindow.getFocusedWindow();
    if (!w) return;
    w.webContents.send('dex:menu', fn);
  };
  const tpl = [
    {
      label: 'File',
      submenu: [
        { label: 'New tab', accelerator: 'CmdOrCtrl+T', click: () => activeTab('new-tab') },
        { label: 'New window', accelerator: 'CmdOrCtrl+N', click: () => browser.newWindow() },
        { label: 'New private window', accelerator: 'CmdOrCtrl+Shift+P', click: () => browser.newPrivateWindow() },
        { label: 'Bookmark this page', accelerator: 'CmdOrCtrl+D', click: () => activeTab('bookmark') },
        { label: 'Bookmark all tabs', accelerator: 'CmdOrCtrl+Shift+D', click: () => activeTab('bookmark-all-tabs') },
        { label: 'Close tab', accelerator: 'CmdOrCtrl+W', click: () => activeTab('close-tab') },
        { label: 'Reopen closed tab', accelerator: 'CmdOrCtrl+Shift+T', click: () => activeTab('reopen-tab') },
        { type: 'separator' },
        { label: 'Save page as HTML or MHTML', accelerator: 'CmdOrCtrl+S', click: () => activeTab('save-page') },
        { label: 'Print page', accelerator: 'CmdOrCtrl+P', click: () => activeTab('print') },
        { label: 'Quit Dexerion', accelerator: 'CmdOrCtrl+Shift+Q', role: 'quit' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => activeTab('reload') },
        { label: 'Hard reload', accelerator: 'CmdOrCtrl+Shift+R', click: () => activeTab('hard-reload') },
        { label: 'Screenshot / record…', accelerator: 'CmdOrCtrl+Shift+S', click: () => activeTab('snip') },
        { label: 'Find in page', accelerator: 'CmdOrCtrl+F', click: () => activeTab('find-page') },
        { label: 'Reader view', accelerator: 'F9', click: () => activeTab('reader') },
        { label: 'Command palette', accelerator: 'CmdOrCtrl+K', click: () => activeTab('command-palette') },
        { label: 'Search tabs', accelerator: 'CmdOrCtrl+Shift+E', click: () => activeTab('tab-search') },
        { label: 'Full screen', accelerator: 'F11', click: () => activeTab('fullscreen') },
        { label: 'Focus address bar', accelerator: 'CmdOrCtrl+L', click: () => activeTab('focus-url') },
    { label: 'Dexerion AI', accelerator: 'CmdOrCtrl+Shift+A', click: () => activeTab('ai-panel') },
        { label: 'New AI chat', accelerator: 'CmdOrCtrl+Shift+O', click: () => activeTab('ai-new-chat') },
        { label: 'Assistant settings', click: () => activeTab('ai-settings') },
        { label: 'Files — reports and chats', click: () => activeTab('files') },
        { type: 'separator' },
        { label: 'Inspector', accelerator: 'F12', click: () => activeTab('inspector') },
        { label: 'Inspect element', accelerator: 'CmdOrCtrl+Shift+C', click: () => activeTab('inspect-element') },
        { type: 'separator' },
        { label: 'Next tab', accelerator: 'CmdOrCtrl+Tab', click: () => activeTab('next-tab') },
        { label: 'Previous tab', accelerator: 'CmdOrCtrl+Shift+Tab', click: () => activeTab('prev-tab') },
        { type: 'separator' },
        ...[1, 2, 3, 4, 5, 6, 7, 8].map(n => ({
          label: `Go to tab ${n}`, accelerator: `CmdOrCtrl+${n}`,
          click: () => activeTab(`tab-${n - 1}`),
        })),
        { label: 'Go to last tab', accelerator: 'CmdOrCtrl+9', click: () => activeTab('tab-last') },
      ],
    },
  ];
  if (process.platform === 'win32' || process.platform === 'linux') {
    // Some Linux desktops hide Minimize and Maximize in their caption layout.
    // Keep all three actions available through the keyboard-accessible menu.
    tpl.push({
      label: '&Window',
      submenu: [
        { label: 'Minimize Window', role: 'minimize' },
        { label: 'Maximize or Restore Window', click: (_item, win) => {
          if (!win || !win.isMaximizable() || win.isFullScreen()) return;
          if (win.isMaximized()) win.unmaximize();
          else win.maximize();
        } },
        // The close role binds Ctrl+W, which belongs to Close Tab here.
        { label: 'Close Window', click: (_item, win) => win?.close() },
      ],
    });
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}

module.exports = { buildAppMenu };
