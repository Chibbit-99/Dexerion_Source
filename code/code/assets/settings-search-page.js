'use strict';

(() => {
  const area = document.getElementById('settings-search-area');
  const input = document.getElementById('settings-search');
  const clear = document.getElementById('clear-settings-search');
  const status = document.getElementById('settings-search-status');
  if (!area || !input || !clear || !status) return;

  const words = text => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  // Use only authored labels and aliases, never form values or profile data.
  // No IPC or requests on input.
  const groups = Array.from(document.querySelectorAll('.dx-page > [data-settings-search]'), card => {
    const title = card.querySelector('.dx-card-head h3')?.textContent || '';
    return [card, words(title + ' ' + card.dataset.settingsSearch)];
  });
  function render() {
    const query = words(input.value);
    let total = 0;
    for (const [card, index] of groups) {
      card.hidden = query.length > 0 && !query.every(term => index.some(word => word.startsWith(term)));
      if (!card.hidden) total++;
    }
    clear.hidden = !input.value;
    const message = !query.length ? '' : total === 0 ? 'No settings sections match.' :
      total === 1 ? '1 matching settings section.' : total + ' matching settings sections.';
    if (status.textContent !== message) status.textContent = message;
  }
  function reset() {
    input.value = '';
    render();
  }
  input.addEventListener('input', render);
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape' && input.value) {
      event.preventDefault();
      reset();
    }
  });
  clear.addEventListener('click', () => {
    reset();
    input.focus();
  });
  document.addEventListener('keydown', event => {
    const target = event.target;
    if (event.key === '/' && !event.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey &&
        !target?.closest?.('input, textarea, select, [role=textbox], [contenteditable]:not([contenteditable=false])')) {
      event.preventDefault();
      input.focus();
    }
  });
  // A settings shortcut such as Startup → Sidebar should work while filtered.
  document.addEventListener('click', event => {
    const href = event.target?.closest?.('a[href^="#"]')?.getAttribute('href');
    if (!href || href.length < 2) return;
    const group = document.getElementById(href.slice(1))?.closest('[data-settings-search]');
    if (group?.hidden) reset();
  });
  render();
  area.hidden = false;
})();
