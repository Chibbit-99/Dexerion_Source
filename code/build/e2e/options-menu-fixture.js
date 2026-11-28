'use strict';

// Options are a native child view, not DOM inside the Playwright shell page.
// Inspect and drive this one view via its real WebContents, just as with tabs.
function optionsEval(app, expression) {
  return app.evaluate(({ BrowserWindow }, script) => {
    const view = BrowserWindow.getAllWindows().flatMap(win => win.contentView.children)
      .find(child => child.webContents && (child.webContents.getURL() || '').includes('/options-menu.html'));
    return view?.getVisible() ? view.webContents.executeJavaScript(script) : null;
  }, expression);
}
async function clickOption(app, action) {
  return app.evaluate(async ({ BrowserWindow }, key) => {
    const owner = BrowserWindow.getAllWindows().find(win => win.contentView.children
      .some(child => child.webContents && (child.webContents.getURL() || '').includes('/options-menu.html')));
    const view = owner?.contentView.children.find(child => child.webContents && (child.webContents.getURL() || '').includes('/options-menu.html'));
    if (!view?.getVisible()) return false;
    const wc = view.webContents;
    const point = await wc.executeJavaScript(`(() => {
      const button = [...document.querySelectorAll('[data-m]')].find(el => el.dataset.m === ${JSON.stringify(key)});
      if (!button) return null;
      button.scrollIntoView({block:'nearest'});
      const b = button.getBoundingClientRect();
      const x = Math.round(b.left + b.width / 2), y = Math.round(b.top + b.height / 2);
      return button.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
    })()`);
    if (!point) return false;
    owner.focus();
    wc.focus();
    wc.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...point });
    wc.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...point });
    return true;
  }, action);
}
module.exports = { optionsEval, clickOption };
