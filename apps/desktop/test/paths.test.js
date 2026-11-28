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

const fs = require('node:fs');
const os = require('node:os');
const {createSecretStore} = require('../src/secrets');

test('secrets are stored encrypted and read back; bad names and no encryption are refused', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'minidev-')), 'secrets.json');
    const fakeSafeStorage = {
        isEncryptionAvailable: () => true,
        encryptString: s => Buffer.from(`enc:${s}`),
        decryptString: b => b.toString().replace(/^enc:/, '')
    };
    const store = createSecretStore({file, safeStorage: fakeSafeStorage});
    assert.strictEqual(store.set('ai-key:gemini', 'AIza-secret'), true);
    assert.strictEqual(store.get('ai-key:gemini'), 'AIza-secret');
    assert.ok(!fs.readFileSync(file, 'utf8').includes('AIza-secret'), 'not stored in plain text');
    assert.strictEqual(store.set('../evil', 'x'), false);
    store.set('ai-key:gemini', '');
    assert.strictEqual(store.get('ai-key:gemini'), '');
    const noCrypto = createSecretStore({file, safeStorage: {...fakeSafeStorage, isEncryptionAvailable: () => false}});
    assert.strictEqual(noCrypto.set('ai-key:gemini', 'x'), false);
});
