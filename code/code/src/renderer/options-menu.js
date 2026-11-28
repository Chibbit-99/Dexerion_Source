'use strict';
const params = new URLSearchParams(location.search);
document.documentElement.dataset.theme = params.get('theme') === 'light' ? 'light' : 'dark';
const accent = params.get('accent') || '';
if (/^#[\da-f]{6}$/i.test(accent)) document.documentElement.style.setProperty('--accent', accent);
const skin = params.get('skin') || '';
if (/^[a-z0-9-]+$/.test(skin) && skin !== 'dexerion') {
  document.documentElement.dataset.skin = skin;
  const stylesheet = document.createElement('link');
  stylesheet.rel = 'stylesheet';
  stylesheet.href = 'skins/' + skin + '.css';
  document.head.appendChild(stylesheet);
}
document.body.innerHTML = optionsMenuMarkup;
document.getElementById('dmenu-acc').textContent = params.get('account') || 'Account';
const menu = document.getElementById('dmenu');
const items = [...menu.querySelectorAll('[data-m]')];
function select(item) {
  for (const button of items) button.tabIndex = button === item ? 0 : -1;
  item.focus();
  item.scrollIntoView({ block: 'nearest' });
}
items[0].tabIndex = 0;
for (const item of items) {
  item.addEventListener('focus', () => {
    for (const button of items) button.tabIndex = button === item ? 0 : -1;
  });
  item.addEventListener('click', () => window.dexOptions.choose(item.dataset.m));
}
document.addEventListener('keydown', e => {
  const index = items.indexOf(document.activeElement);
  if (e.key === 'Escape' || e.key === 'Tab') {
    e.preventDefault();
    window.dexOptions.choose(null);
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    select(items[index < 0 ? (e.key === 'ArrowDown' ? 0 : items.length - 1) :
      (index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]);
  } else if (e.key === 'Home' || e.key === 'End') {
    e.preventDefault();
    select(items[e.key === 'Home' ? 0 : items.length - 1]);
  }
});
if (params.get('keyboard') === '1') select(items[0]);
