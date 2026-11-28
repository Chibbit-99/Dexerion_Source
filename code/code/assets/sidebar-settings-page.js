'use strict';
(() => {
  const root = document.getElementById('sidebar');
  if (!root) return;
  const status = root.querySelector('#sidebar-save-status');
  const toolRows = root.querySelector('#sidebar-tool-rows');
  const rail = [...root.querySelectorAll('[data-sidebar]')];
  const toolControls = new Map();
  let saving = Promise.resolve(), ready = false;

  function setStatus(message, error = false) {
    status.textContent = message;
    status.toggleAttribute('data-error', error);
  }
  function paint(state) {
    if (!toolControls.size) for (const item of state.catalog) {
      const row = document.createElement('div'); row.className = 'dx-row';
      const text = document.createElement('div'); text.className = 'tx';
      const title = document.createElement('b'); title.textContent = item.title;
      const control = document.createElement('div'); control.className = 'ctl';
      const select = document.createElement('select'); select.setAttribute('aria-label', item.title + ' placement');
      for (const [value, label] of [['off', 'Off'], ['inline', 'Inline'], ['popup', 'Icon / popup']]) {
        const option = document.createElement('option'); option.value = value; option.textContent = label; select.append(option);
      }
      select.onchange = () => save({ tools: { [item.id]: select.value } });
      text.append(title); control.append(select); row.append(text, control); toolRows.append(row);
      toolControls.set(item.id, select);
    }
    for (const [id, input] of toolControls) input.value = state.tools[id] || 'off';
    for (const input of rail) {
      const key = input.dataset.sidebar;
      if (input.type === 'checkbox') input.checked = state.rail[key];
      else input.value = state.rail[key];
      input.disabled = (key === 'railHoverDelay' || key === 'railCloseDelay' || key === 'railAnimate') && state.rail.railMode !== 'auto';
    }
    root.dataset.ready = 'true';
    ready = true;
  }
  async function read(attempts = 1) {
    for (let i = 0; i < attempts; i++) {
      try {
        paint(await window.dexerion.invoke('dex:sidebar-settings'));
        return;
      } catch (err) {
        if (i + 1 === attempts) setStatus('Sidebar settings could not be loaded. Reload this page to try again.', true);
        else await new Promise(resolve => setTimeout(resolve, 125));
      }
    }
  }
  function save(patch) {
    const perform = async () => {
      try {
        paint(await window.dexerion.invoke('dex:sidebar-settings', patch));
        setStatus('Sidebar settings saved.');
      } catch (err) {
        await read();
        setStatus('Could not save the sidebar setting. Try again.', true);
      }
    };
    saving = saving.then(perform, perform);
  }
  for (const input of rail) input.onchange = async () => {
    const value = input.type === 'checkbox' ? input.checked : input.type === 'number' ? input.valueAsNumber : input.value;
    if (input.type === 'number' && (!Number.isFinite(value) || !input.checkValidity())) {
      await read();
      setStatus('Enter a value between ' + input.min + ' and ' + input.max + '.', true);
      return;
    }
    save({ rail: { [input.dataset.sidebar]: value } });
  };
  window.addEventListener('focus', () => { if (ready) saving.then(() => read()); });
  if (location.hash === '#sidebar') {
    root.scrollIntoView({ block: 'start' });
    root.querySelector('h3').focus({ preventScroll: true });
  }
  read(6);
})();
