'use strict';
(() => {
  const id = key => document.getElementById('keyword-' + key);
  const form = id('form'), fields = id('fields'), word = id('word'), kind = id('kind'), target = id('target');
  const list = id('list'), status = id('status'), save = id('save'), cancel = id('cancel');
  let previous = null, busy = false;
  function help() {
    const search = kind.value === 'search';
    target.placeholder = search ? 'https://example.com/search?q=%s' : 'https://example.com/docs';
    id('help').textContent = search
      ? 'Use HTTPS and put %s in one whole query value, for example ?q=%s. HTTP only works on loopback.'
      : 'Use an HTTPS address, or HTTP on loopback. The keyword is one word of letters, digits or hyphens, starting with a letter.';
  }
  function paint(rules) {
    id('empty').hidden = rules.length !== 0;
    list.replaceChildren(...rules.sort((a, b) => a.keyword.localeCompare(b.keyword)).map(rule => {
      const row = document.createElement('li');
      const detail = document.createElement('span');
      const key = document.createElement('code');
      key.textContent = '!' + rule.keyword;
      detail.append(key, (rule.kind === 'search' ? 'Search ' : 'Open ') + new URL(rule.target).host);
      const button = (label, click) => {
        const el = document.createElement('button');
        el.className = 'btn ghost';
        el.type = 'button';
        el.textContent = label;
        el.setAttribute('aria-label', label + ' !' + rule.keyword);
        el.onclick = click;
        return el;
      };
      row.append(detail, button('Edit', () => {
        previous = rule.keyword;
        word.value = rule.keyword;
        kind.value = rule.kind;
        target.value = rule.target;
        save.textContent = 'Save shortcut';
        cancel.hidden = false;
        status.textContent = '';
        help();
        word.focus();
      }), button('Remove', () => update({ action: 'remove', keyword: rule.keyword })));
      return row;
    }));
  }
  function resetForm() {
    previous = null;
    form.reset();
    save.textContent = 'Add shortcut';
    cancel.hidden = true;
    help();
  }
  async function update(patch = null) {
    if (busy) return;
    busy = true;
    fields.disabled = true;
    for (const button of list.querySelectorAll('button')) button.disabled = true;
    try {
      const rules = await window.dexerion.invoke('dex:search-keywords', patch);
      paint(rules);
      if (patch?.action === 'save' || (patch?.action === 'remove' && patch.keyword === previous)) resetForm();
      status.textContent = patch?.action === 'remove' ? 'Shortcut removed.' : patch ? 'Shortcut saved.' : '';
    } catch (err) { status.textContent = err.message; }
    finally {
      fields.disabled = false;
      for (const button of list.querySelectorAll('button')) button.disabled = false;
      busy = false;
    }
  }
  kind.onchange = help;
  cancel.onclick = () => { resetForm(); status.textContent = ''; };
  form.onsubmit = event => {
    event.preventDefault();
    update({ action: 'save', previous, keyword: word.value, kind: kind.value, target: target.value.trim() });
  };
  resetForm();
  update();
})();
