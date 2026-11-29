'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { prepareChatMarkdown, writeChatMarkdown } = require('../../code/src/main/ai-chat-markdown');

test('only transcript turns become literal Markdown blocks, never attachments or hidden fields', () => {
  const { fileName, text } = prepareChatMarkdown({ title: '../Cafeé : Contoso / \\ Review?', messages: [
    { role: 'user', text: 'Question\r\n> multi-line\rline', context: { text: 'DO_NOT_EXPORT_CONTEXT' } },
    { role: 'model', text: '![beacon](https://example.invalid/track)\n<script>run()</script>\n~~~\n# content\n~~~',
      thinking: 'DO_NOT_EXPORT_THINKING', steps: ['DO_NOT_EXPORT_STEPS'] },
    { role: 'user', text: ' ', images: [{ url: 'DO_NOT_EXPORT_IMAGES' }], artifact: { name: 'DO_NOT_EXPORT_ARTIFACT' } },
    { role: 'system', text: 'DO_NOT_EXPORT_SYSTEM' },
  ] });
  assert.equal(fileName, 'Dexerion chat - Cafeé Contoso Review.md');
  assert.equal(text, '# Dexerion chat\n\n## You\n\n    Question\n    > multi-line\n    line\n\n## Dexi\n\n    ![beacon](https://example.invalid/track)\n    <script>run()</script>\n    ~~~\n    # content\n    ~~~\n');
  assert.doesNotMatch(text, /DO_NOT_EXPORT/);
  assert.equal(prepareChatMarkdown({ messages: [{ role: 'user', text: '\n  \t', images: ['not exported'] }] }), null);
  assert.equal(prepareChatMarkdown({ title: '../../../', messages: [{ role: 'user', text: 'test' }] }).fileName, 'Dexerion chat.md');
});

test('long chats are rejected explicitly rather than silently truncated', () => {
  const turn = { role: 'user', text: '界'.repeat(20000) };
  assert.throws(() => prepareChatMarkdown({ messages: Array(4097).fill({ text: '' }) }), /too long/);
  assert.throws(() => prepareChatMarkdown({ messages: [{ role: 'model', text: 'x'.repeat(20001) }] }), /too long/);
  assert.throws(() => prepareChatMarkdown({ messages: Array(40).fill(turn) }), /too long/);
});

test('write safely replaces the selected file and tidies scratch on success or failure', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dexerion-chat-export-test-'));
  try {
    const target = path.join(dir, 'chat.md');
    await fs.writeFile(target, 'previous');
    await writeChatMarkdown(target, '# approved text\n');
    assert.equal(await fs.readFile(target, 'utf8'), '# approved text\n');
    if (process.platform !== 'win32') assert.equal((await fs.stat(target)).mode & 0o777, 0o600);
    const directory = path.join(dir, 'unwritable-as-file.md');
    await fs.mkdir(directory);
    await fs.writeFile(path.join(directory, 'keep.txt'), 'do not touch');
    await assert.rejects(writeChatMarkdown(directory, 'should not be written'));
    assert.equal(await fs.readFile(path.join(directory, 'keep.txt'), 'utf8'), 'do not touch');
    assert.deepEqual((await fs.readdir(dir)).sort(), ['chat.md', 'unwritable-as-file.md']);
  } finally {
    await fs.rm(dir, { force: true, recursive: true });
  }
});
