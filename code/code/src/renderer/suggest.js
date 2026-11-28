'use strict';
const panel = document.getElementById('dex-suggestions');
const { paint, select, bindRows, invoke } = window.DexerionSuggestions;
let requestId = 0;
window.dexerion.on('dex:suggest-data', (packet) => {
  requestId = packet.id;
  document.documentElement.dataset.theme = packet.theme;
  document.documentElement.style.setProperty('--accent', packet.accent);
  paint(panel, packet.items, packet.index);
});
window.dexerion.on('dex:suggest-selection', (packet) => {
  if (packet.id === requestId) select(panel, packet.index);
});
bindRows(panel, (index) => invoke('overlay-command', requestId, 'pick', index));
document.addEventListener('keydown', (e) => {
  const command = { ArrowUp: 'up', ArrowDown: 'down', Enter: 'pick', Escape: 'close' }[e.key];
  if (!command) return;
  e.preventDefault();
  invoke('overlay-command', requestId, command);
});
