'use strict';

// Renderer, organizer, and HTML export use the same defensive projection.
// Existing “Bookmark all tabs” groups have no parentId, so they remain at the
// Other bookmarks root without rewriting the saved profile at startup.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DexBookmarkTree = factory();
})(globalThis, () => {
  const MAX_DEPTH = 24, MAX_NAME = 120, MAX_FOLDERS = 2000;
  const reserved = new Set(['bar', 'other']);
  const nameKey = name => name.normalize('NFC').toLowerCase();

  function build(records) {
    const folders = new Map(), parents = new Map(), children = new Map();
    for (const f of Array.isArray(records) ? records : []) {
      if (typeof f?.id === 'string' && f.id && !reserved.has(f.id) && !folders.has(f.id)) folders.set(f.id, f);
    }
    // A corrupt path must not hide otherwise readable bookmarks or make
    // rendering recursive without bound. Treat it as a top-level folder.
    for (const [id, f] of folders) {
      const seen = new Set([id]);
      let parent = f.parentId ?? null;
      for (let next = parent; next !== null; next = folders.get(next).parentId ?? null) {
        if (!folders.has(next) || seen.has(next) || seen.size >= MAX_DEPTH) {
          parent = null;
          break;
        }
        seen.add(next);
      }
      parents.set(id, parent);
      const branch = children.get(parent) || [];
      branch.push(id);
      children.set(parent, branch);
    }
    function ancestors(id) {
      const out = [];
      for (let at = id; folders.has(at); at = parents.get(at)) out.push(at);
      return out; // Includes id itself, but never the system root.
    }
    function regionDepth(id) {
      const todo = [[id, 1]];
      let deepest = 0;
      while (todo.length) {
        const [at, depth] = todo.pop();
        deepest = Math.max(deepest, depth);
        for (const child of children.get(at) || []) todo.push([child, depth + 1]);
      }
      return deepest;
    }
    function label(id) {
      const name = folders.get(id)?.name;
      return typeof name === 'string' && name.trim() ? name : 'Saved tabs';
    }
    function path(id) { return ancestors(id).reverse().map(label).join(' › '); }
    function rootOf(id) {
      const top = ancestors(id).at(-1);
      return folders.get(top)?.root === 'bar' ? 'bar' : 'other';
    }
    function top(root) { return (children.get(null) || []).filter(id => rootOf(id) === root); }
    return { folders, parents, children, ancestors, regionDepth, label, path, rootOf, top };
  }
  return { build, nameKey, MAX_DEPTH, MAX_NAME, MAX_FOLDERS };
});
