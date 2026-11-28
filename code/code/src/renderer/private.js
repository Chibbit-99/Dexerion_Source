'use strict';
const $ = id => document.getElementById(id);
const address = $('address'), strip = $('tabs'), refresh = $('refresh');
let displayKey = '', previousActive = '', current = null;
const command = (name, value) => window.dexPrivate.command(name, value).catch(() => {
  $('notice').textContent = 'This private window could not complete the action.';
});
function drawTabs(state) {
  const key = JSON.stringify([state.active, state.tabs]);
  if (key === displayKey) return;
  displayKey = key;
  const focused = strip.contains(document.activeElement) ? document.activeElement.getAttribute('data-id') : null;
  strip.replaceChildren();
  for (const tab of state.tabs) {
    const wrapper = document.createElement('div');
    wrapper.className = 'tab-wrap';
    const open = document.createElement('button');
    open.type = 'button';
    open.setAttribute('role', 'tab');
    open.dataset.id = tab.id;
    open.setAttribute('aria-selected', String(tab.id === state.active));
    open.textContent = tab.title;
    open.title = tab.title;
    open.onclick = () => command('select-tab', tab.id);
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'tab-x';
    close.textContent = '×';
    close.setAttribute('aria-label', 'Close ' + tab.title);
    close.onclick = () => command('close-tab', tab.id);
    wrapper.append(open, close);
    strip.append(wrapper);
  }
  if (focused) [...strip.querySelectorAll('[data-id]')].find(el => el.dataset.id === focused)?.focus();
}
window.dexPrivate.onState(state => {
  current = state;
  document.documentElement.dataset.theme = state.appearance.theme;
  document.documentElement.style.setProperty('--private-color', state.appearance.accent);
  const tab = state.tabs.find(t => t.id === state.active);
  if (!document.hasFocus() || document.activeElement !== address || previousActive !== state.active) address.value = tab?.url || '';
  previousActive = state.active;
  $('start').hidden = Boolean(tab?.url);
  $('notice').textContent = state.error || '';
  $('back').disabled = !state.canBack;
  $('forward').disabled = !state.canForward;
  refresh.disabled = !tab?.url;
  refresh.setAttribute('aria-label', state.loading ? 'Stop loading' : 'Reload');
  refresh.textContent = state.loading ? '×' : '↻';
  drawTabs(state);
});
window.dexPrivate.onFocus(() => { address.focus(); address.select(); });
$('navigation').onsubmit = e => {
  e.preventDefault();
  void command('goto', address.value);
};
$('new-tab').onclick = () => command('new-tab');
$('another-window').onclick = () => command('new-window');
$('back').onclick = () => command('back');
$('forward').onclick = () => command('forward');
refresh.onclick = () => command(current?.loading ? 'stop' : 'reload');
// Keep shortcuts available when the shell owns focus. The main process also
// consumes them for the native page view, where this DOM cannot see keys.
document.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.repeat || !(e.ctrlKey || e.metaKey) || e.altKey) return;
  const key = e.key.toLowerCase();
  const action = key === 'tab' ? (e.shiftKey ? 'previous' : 'next')
    : e.shiftKey ? ({ p: 'new-window' })[key]
      : ({ t: 'new-tab', w: 'close-tab', l: 'address', r: 'reload' })[key];
  if (!action) return;
  e.preventDefault();
  void command(action);
});
