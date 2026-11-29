'use strict';

// Menus are built on demand. Oversized imports stay available in the Library.
const bookmarkTree = require('../../assets/bookmark-tree');
const { webUrl } = require('./browser-parity');
const MAX_ROWS = 180, MAX_SIBLINGS = 30;
const label = value => value.trim().replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 120).replaceAll('&', '&&');

function toolbarBranch(data, topId) {
  if (typeof topId !== 'string' || !topId || topId.length > 256) return null;
  const tree = bookmarkTree.build(data?.tabFolders);
  const top = tree.folders.get(topId);
  return top?.root === 'bar' && top.parentId == null ? tree : null;
}

function folderRows(data, topId) {
  const tree = toolbarBranch(data, topId);
  if (!tree) return null;
  const links = new Map();
  for (const item of data.roots?.bar || []) {
    if (typeof item?.id !== 'string' || typeof item.tabFolderId !== 'string' || !webUrl(item.url)) continue;
    const entries = links.get(item.tabFolderId) || [];
    entries.push(item);
    links.set(item.tabFolderId, entries);
  }
  let remaining = MAX_ROWS;
  function build(id) {
    const children = tree.children.get(id) || [];
    const bookmarks = links.get(id) || [];
    const count = children.length + bookmarks.length;
    const budget = Math.min(count, MAX_SIBLINGS, remaining);
    remaining -= budget; // Reserve sibling rows before recursing.
    const shownFolders = children.slice(0, budget);
    const rows = [
      ...shownFolders.map(child => ({ label: label(tree.label(child)), submenu: build(child) })),
      ...bookmarks.slice(0, budget - shownFolders.length).map(item => ({
        label: label(typeof item.title === 'string' && item.title.trim() ? item.title : item.url),
        action: { bookmark: item.id, folder: id, url: item.url },
      })),
    ];
    if (!count) rows.push({ label: 'No bookmarks in this folder', enabled: false });
    if (rows.length) rows.push({ type: 'separator' });
    rows.push({
      label: count > budget ? 'More in the Bookmark Library…' : 'Manage this folder…',
      action: { folder: id },
    });
    return rows;
  }
  return build(topId);
}

function resolveAction(data, topId, action) {
  const tree = toolbarBranch(data, topId);
  if (!tree || !tree.ancestors(action.folder).includes(topId)) return null;
  if (!action.bookmark) return 'dexerion://bookmarks#folder=' + encodeURIComponent(action.folder);
  const live = (data.roots?.bar || []).find(item => item?.id === action.bookmark
    && item.tabFolderId === action.folder && item.url === action.url);
  return webUrl(live?.url)?.href ?? null;
}

module.exports = { folderRows, resolveAction };
