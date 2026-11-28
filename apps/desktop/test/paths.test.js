const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const {resolveEditorFile} = require('../src/paths');

const root = path.resolve('/minidev/editor');

test('serves files inside the editor folder', () => {
    assert.strictEqual(resolveEditorFile(root, '/editor.html'), path.join(root, 'editor.html'));
    assert.strictEqual(resolveEditorFile(root, '/js/a/b.js'), path.join(root, 'js', 'a', 'b.js'));
});

test('the root path opens the editor', () => {
    assert.strictEqual(resolveEditorFile(root, '/'), path.join(root, 'editor.html'));
});

test('refuses paths that leave the editor folder', () => {
    assert.strictEqual(resolveEditorFile(root, '/../secret.txt'), null);
    assert.strictEqual(resolveEditorFile(root, '/%2e%2e/secret.txt'), null);
    assert.strictEqual(resolveEditorFile(root, '/..%2fsecret.txt'), null);
    assert.strictEqual(resolveEditorFile(root, '/%E0%A4%A'), null);
});
