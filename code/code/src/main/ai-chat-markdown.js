'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

const MAX_TURNS = 4096;
const MAX_TEXT_LENGTH = 20000; // Match the chat storage limit.
const MAX_BYTES = 2 * 1024 * 1024;

function prepareChatMarkdown(chat) {
  const turns = chat?.messages;
  if (!Array.isArray(turns)) return null;
  if (turns.length > MAX_TURNS) throw new Error('This chat is too long to export.');
  const title = typeof chat.title === 'string' ? chat.title.slice(0, 80) : '';
  const stem = title.replace(/[^\p{L}\p{N} _-]+/gu, ' ').trim().replace(/\s+/g, ' ');
  const fileName = (stem ? 'Dexerion chat - ' + stem : 'Dexerion chat') + '.md';
  const parts = ['# Dexerion chat\n'];
  let bytes = Buffer.byteLength(parts[0]);
  for (const turn of turns) {
    if (!turn || !['user', 'model'].includes(turn.role) || typeof turn.text !== 'string') continue;
    if (turn.text.length > MAX_TEXT_LENGTH) throw new Error('This chat is too long to export.');
    if (!turn.text.trim()) continue;
    // Indented code keeps links, HTML, fences and images from model or page
    // output as inert text in a Markdown viewer. Never include attachments,
    // collected page context, reasoning, artifacts, or other hidden fields.
    const literal = turn.text.replace(/\r\n?/g, '\n').replace(/\n/g, '\n    ');
    const block = '\n## ' + (turn.role === 'user' ? 'You' : 'Dexi') + '\n\n    ' + literal + '\n';
    bytes += Buffer.byteLength(block);
    if (bytes > MAX_BYTES) throw new Error('This chat is too long to export.');
    parts.push(block);
  }
  return parts.length > 1 ? { fileName, text: parts.join('') } : null;
}

async function writeChatMarkdown(target, text) {
  // Same-volume rename keeps an existing destination unchanged on a failed
  // write. A unique private scratch folder keeps concurrent exports apart.
  const scratch = await fs.mkdtemp(path.join(path.dirname(target), '.dexerion-chat-'));
  try {
    const temporary = path.join(scratch, 'transcript.md');
    await fs.writeFile(temporary, text, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    await fs.rename(temporary, target);
  } finally {
    await fs.rm(scratch, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = { prepareChatMarkdown, writeChatMarkdown };
