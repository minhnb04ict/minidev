// End-to-end check of the AI buddy with a real provider (local only, never in CI):
//   node --env-file=.env node_modules/electron/cli.js apps/desktop   with MINIDEV_E2E_PROMPT set
// It types the prompt into the panel like a child, waits for the answer, accepts the changes and
// checks that blocks appeared in the workspace. The key is put in the page's session storage only.
const fs = require('node:fs');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Blocks in the scripts area (not the block palette).
const COUNT_BLOCKS = '[...document.querySelectorAll(".blocklyDraggable")].filter(el => !el.closest(".blocklyFlyout")).length';

/**
 * @param {Electron.BrowserWindow} win
 * @param {{prompt: string, apiKey: string, screenshot: string, timeoutMs?: number}} options
 * @returns {Promise<object>} what was seen
 */
const runAssistantE2E = async (win, {prompt, provider = 'gemini', apiKey, screenshot, timeoutMs = 300000}) => {
    const js = code => win.webContents.executeJavaScript(code);
    // Wait for the editor and the panel.
    for (let i = 0; i < 60; i++) {
        if (await js('!!document.querySelector(\'[data-minidev="assistant"], [data-minidev="assistant-open"]\') && !!document.querySelector(".blocklyWorkspace")')) break;
        await sleep(500);
    }
    // Settings: Gemini, ask before changing; key for this session only. Then reload so the panel reads them.
    await js(`
        localStorage.setItem('minidev:ai-settings', JSON.stringify({preset: ${JSON.stringify(provider)}, mode: 'ask', helpLevel: 'full', childAge: '8-10', rememberKey: false}));
        localStorage.setItem('minidev:ai-panel-open', 'true');
        sessionStorage.setItem('minidev:ai-key:' + ${JSON.stringify(provider)}, ${JSON.stringify(apiKey)});
        true`);
    win.webContents.reload();
    await new Promise(resolve => win.webContents.once('did-finish-load', resolve));
    for (let i = 0; i < 60; i++) {
        if (await js('!!document.querySelector(\'[data-minidev="assistant"] textarea:not([disabled])\') && !!document.querySelector(".blocklyWorkspace")')) break;
        await sleep(500);
    }
    const blocksBefore = await js(COUNT_BLOCKS);

    // Type and send, as a child would (React needs the native setter + an input event).
    await js(`(() => {
        const box = document.querySelector('[data-minidev="assistant"] textarea');
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
        setter.call(box, ${JSON.stringify(prompt)});
        box.dispatchEvent(new Event('input', {bubbles: true}));
        box.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
        return true;
    })()`);

    // Wait for the answer: an accept button (ask mode), or an error.
    const started = Date.now();
    let state = null;
    while (Date.now() - started < timeoutMs) {
        state = await js(`(() => {
            const panel = document.querySelector('[data-minidev="assistant"]');
            const buttons = [...panel.querySelectorAll('button')].map(b => b.textContent);
            return {
                accept: buttons.findIndex(t => /Dùng thay đổi|Use these/.test(t)),
                working: !!panel.querySelector('[class*="spinner"]'),
                text: panel.innerText.slice(-1500)
            };
        })()`);
        if (state.accept >= 0 || (!state.working && Date.now() - started > 5000)) break;
        await sleep(1000);
    }
    const seconds = Math.round((Date.now() - started) / 1000);
    if (state && state.accept >= 0) {
        await js(`[...document.querySelectorAll('[data-minidev="assistant"] button')][${state.accept}].click(); true`);
        await sleep(3000);
    }
    const blocksAfter = await js(COUNT_BLOCKS);
    const pageOverflows = await js('document.documentElement.scrollHeight > window.innerHeight + 1');
    const image = await win.webContents.capturePage();
    fs.writeFileSync(screenshot, image.toPNG());
    return {seconds, accepted: !!(state && state.accept >= 0), blocksBefore, blocksAfter, pageOverflows, panelText: state && state.text};
};

module.exports = {runAssistantE2E};

/**
 * The AI settings "Test connection" button, as a parent would use it.
 * @param {Electron.BrowserWindow} win
 * @param {{provider: string, apiKey: string, model?: string}} options
 * @returns {Promise<string>} the result text under the form
 */
const runSettingsTestE2E = async (win, {provider, apiKey, model = ''}) => {
    const js = code => win.webContents.executeJavaScript(code);
    await js(`
        localStorage.setItem('minidev:ai-settings', JSON.stringify({preset: ${JSON.stringify(provider)}, model: ${JSON.stringify(model)}, mode: 'ask', helpLevel: 'full', childAge: '8-10', rememberKey: false}));
        localStorage.setItem('minidev:ai-panel-open', 'true');
        localStorage.removeItem('minidev:ai-parent-pin');
        sessionStorage.setItem('minidev:ai-key:' + ${JSON.stringify(provider)}, ${JSON.stringify(apiKey)});
        true`);
    win.webContents.reload();
    await new Promise(resolve => win.webContents.once('did-finish-load', resolve));
    for (let i = 0; i < 60; i++) {
        if (await js('!!document.querySelector(\'[data-minidev="assistant-settings"]\')')) break;
        await sleep(500);
    }
    await js('document.querySelector(\'[data-minidev="assistant-settings"]\').click(); true');
    await sleep(800);
    // The settings form loads its saved model from settings: put the model text in, like typing.
    await js(`(() => {
        const box = document.querySelector('[data-minidev="assistant"] input[name="model"]');
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(box, ${JSON.stringify(model)});
        box.dispatchEvent(new Event('input', {bubbles: true}));
        return true;
    })()`);
    // MINIDEV_E2E_LOAD_MODELS: press "Load model list" instead of "Test connection".
    await js(process.env.MINIDEV_E2E_LOAD_MODELS ?
        'document.querySelector(\'[data-minidev="load-models"]\').click(); true' :
        `[...document.querySelectorAll('[data-minidev="assistant"] button')].find(b => /Kiểm tra kết nối|Test connection/.test(b.textContent)).click(); true`);
    for (let i = 0; i < 90; i++) {
        const text = await js(`(() => {
            // The result line has the "ok" or "error" style (CSS module names: assistant_ok_..., assistant_error_...).
            const p = document.querySelector('[data-minidev="assistant"] form p[class*="assistant_ok"], [data-minidev="assistant"] form p[class*="assistant_error"]');
            return p ? p.textContent : '';
        })()`);
        if (text) return text;
        await sleep(1000);
    }
    return '(no result)';
};

module.exports.runSettingsTestE2E = runSettingsTestE2E;

/**
 * Responsive layout check: for several window sizes, the chat panel at its default width and dragged
 * to its widest (with the arrow keys on the resize handle, like a keyboard user).
 * @param {Electron.BrowserWindow} win
 * @param {Array<[number, number]>} sizes window content sizes
 * @returns {Promise<Array<object>>} one row per size and panel width
 */
const runLayoutE2E = async (win, sizes) => {
    const js = code => win.webContents.executeJavaScript(code);
    await js(`localStorage.setItem('minidev:ai-panel-open', 'true'); localStorage.removeItem('minidev:ai-panel-width'); true`);
    win.webContents.reload();
    await new Promise(resolve => win.webContents.once('did-finish-load', resolve));
    for (let i = 0; i < 60 && !(await js('!!document.querySelector(".blocklyWorkspace")')); i++) await sleep(500);
    const measure = () => js(`(() => {
        const panel = document.querySelector('[data-minidev="assistant"]');
        const open = document.querySelector('[data-minidev="assistant-open"]');
        const stage = document.querySelector('[class*="gui_stage-and-target-wrapper_"]');
        const blocks = document.querySelector('[class*="gui_editor-wrapper_"]');
        const de = document.documentElement;
        const rect = el => (el ? Math.round(el.getBoundingClientRect().width) : 0);
        return {
            window: window.innerWidth,
            mode: panel ? (getComputedStyle(panel).position === 'fixed' ? 'overlay' : 'column') :
                (open && getComputedStyle(open).position === 'fixed' ? 'button' : 'bar'),
            panel: rect(panel),
            share: panel ? Math.round(rect(panel) / window.innerWidth * 100) : 0,
            blocks: rect(blocks),
            stage: rect(stage),
            overflow: de.scrollWidth > window.innerWidth + 1 || de.scrollHeight > window.innerHeight + 1
        };
    })()`);
    const rows = [];
    for (const [w, h] of sizes) {
        win.setContentSize(w, h);
        await sleep(900);
        // Open the panel if a small screen started it closed.
        await js(`(() => { const b = document.querySelector('[data-minidev="assistant-open"]'); if (b) b.click(); return true; })()`);
        await sleep(600);
        rows.push({case: 'default', ...(await measure())});
        if (process.env.MINIDEV_E2E_SHOTS) {
            fs.writeFileSync(`${process.env.MINIDEV_E2E_SHOTS}/layout-${w}-default.png`, (await win.webContents.capturePage()).toPNG());
        }
        // Widest: press ArrowLeft on the handle until it stops growing.
        await js(`(() => {
            const handle = document.querySelector('[data-minidev="assistant-resize"]');
            if (!handle) return false;
            handle.focus();
            for (let i = 0; i < 80; i++) handle.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowLeft', bubbles: true}));
            return true;
        })()`);
        await sleep(900);
        rows.push({case: 'widest', ...(await measure())});
        if (process.env.MINIDEV_E2E_SHOTS) {
            fs.writeFileSync(`${process.env.MINIDEV_E2E_SHOTS}/layout-${w}-widest.png`, (await win.webContents.capturePage()).toPNG());
        }
        // Back to the default width (double-click the handle).
        await js(`(() => { const h = document.querySelector('[data-minidev="assistant-resize"]'); if (h) h.dispatchEvent(new MouseEvent('dblclick', {bubbles: true})); return true; })()`);
        await sleep(400);
    }
    return rows;
};

module.exports.runLayoutE2E = runLayoutE2E;

/**
 * Costume tab: Devi draws a new costume (same character), then fixes it with a comment.
 * @param {Electron.BrowserWindow} win
 * @param {{provider: string, apiKey: string, steps: Array<{action: 'add'|'edit', text: string}>, shots: string}} options
 */
const runCostumeE2E = async (win, {provider, apiKey, steps, shots}) => {
    const js = code => win.webContents.executeJavaScript(code);
    await js(`
        localStorage.setItem('minidev:ai-settings', JSON.stringify({preset: ${JSON.stringify(provider)}, mode: 'ask'}));
        localStorage.setItem('minidev:ai-panel-open', 'false');
        sessionStorage.setItem('minidev:ai-key:' + ${JSON.stringify(provider)}, ${JSON.stringify(apiKey)});
        true`);
    win.webContents.reload();
    await new Promise(resolve => win.webContents.once('did-finish-load', resolve));
    for (let i = 0; i < 60 && !(await js('!!document.querySelector(".blocklyWorkspace")')); i++) await sleep(500);
    await sleep(1500);
    // The Costumes tab is the second tab.
    await js('document.querySelectorAll(\'[role="tab"]\')[1].click(); true');
    for (let i = 0; i < 30 && !(await js('!!document.querySelector(\'[data-minidev="costume-ai"]\')')); i++) await sleep(500);
    const costumeCount = () => js('document.querySelectorAll(\'[class*="sprite-selector-item_sprite-selector-item"]\').length');
    const rows = [];
    for (const [n, step] of steps.entries()) {
        const before = await costumeCount();
        await js(`(() => {
            const box = document.querySelector('[data-minidev="costume-ai"] input');
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
            setter.call(box, ${JSON.stringify(step.text)});
            box.dispatchEvent(new Event('input', {bubbles: true}));
            document.querySelector('[data-minidev="costume-ai-${step.action}"]').click();
            return true;
        })()`);
        const started = Date.now();
        let state = {};
        while (Date.now() - started < 240000) {
            state = await js(`({
                preview: !!document.querySelector('[data-minidev="costume-ai-preview"]'),
                text: document.querySelector('[data-minidev="costume-ai"]').innerText
            })`);
            if (state.preview || /lỗi|không|Error|No picture|Chưa có/i.test(state.text.split('\n').slice(1).join(' '))) break;
            await sleep(1000);
        }
        const seconds = Math.round((Date.now() - started) / 1000);
        if (state.preview) {
            fs.writeFileSync(`${shots}/costume-${n}-preview.png`, (await win.webContents.capturePage()).toPNG());
            await js('document.querySelector(\'[data-minidev="costume-ai-use"]\').click(); true');
            await sleep(2500);
        }
        fs.writeFileSync(`${shots}/costume-${n}-after.png`, (await win.webContents.capturePage()).toPNG());
        rows.push({step: step.action, seconds, preview: state.preview, costumesBefore: before, costumesAfter: await costumeCount(),
            bar: state.text.replace(/\n/g, ' | ').slice(0, 200)});
    }
    return rows;
};

module.exports.runCostumeE2E = runCostumeE2E;

/**
 * Preview of Devi's changes in the blocks area: turn 1 writes a script (accepted), turn 2 changes it.
 * Screenshots: the preview (faded new script beside the outlined old one), the test run, the result.
 */
const runPreviewE2E = async (win, {provider, apiKey, prompts, shots}) => {
    const js = code => win.webContents.executeJavaScript(code);
    await js(`
        localStorage.setItem('minidev:ai-settings', JSON.stringify({preset: ${JSON.stringify(provider)}, mode: 'ask'}));
        localStorage.setItem('minidev:ai-panel-open', 'true');
        localStorage.setItem('minidev:ai-panel-width', '360');
        sessionStorage.setItem('minidev:ai-key:' + ${JSON.stringify(provider)}, ${JSON.stringify(apiKey)});
        true`);
    win.webContents.reload();
    await new Promise(resolve => win.webContents.once('did-finish-load', resolve));
    for (let i = 0; i < 60 && !(await js('!!document.querySelector(\'[data-minidev="assistant"] textarea:not([disabled])\')')); i++) await sleep(500);
    await sleep(1500);
    const send = text => js(`(() => {
        const box = document.querySelector('[data-minidev="assistant"] textarea');
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
        setter.call(box, ${JSON.stringify(text)});
        box.dispatchEvent(new Event('input', {bubbles: true}));
        box.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
        return true;
    })()`);
    const waitPending = async () => {
        const started = Date.now();
        while (Date.now() - started < 240000) {
            if (await js('!!document.querySelector(\'[data-minidev="assistant-pending"]\')')) return Math.round((Date.now() - started) / 1000);
            if (await js('!document.querySelector(\'[data-minidev="assistant"] [class*="spinner"]\')') && Date.now() - started > 8000) return -1;
            await sleep(1000);
        }
        return -1;
    };
    const click = text => js(`(() => { const b = [...document.querySelectorAll('[data-minidev="assistant"] button')].find(x => ${text}.test(x.textContent)); if (b) b.click(); return !!b; })()`);
    const ghosts = () => js('({new: document.querySelectorAll(".minidev-ghost-new").length, old: document.querySelectorAll(".minidev-ghost-old").length})');
    const rows = [];
    for (const [n, prompt] of prompts.entries()) {
        await send(prompt);
        const seconds = await waitPending();
        await sleep(1500);
        const g = await ghosts();
        fs.writeFileSync(`${shots}/preview-${n}-shown.png`, (await win.webContents.capturePage()).toPNG());
        let tested = false;
        if (n === prompts.length - 1 && seconds >= 0) {
            tested = await click('/Chạy thử|Try it/');
            await sleep(3000);
            fs.writeFileSync(`${shots}/preview-${n}-testing.png`, (await win.webContents.capturePage()).toPNG());
            await click('/Dừng chạy thử|Stop trying/');
            await sleep(1500);
        }
        const accepted = seconds >= 0 && await click('/Dùng thay đổi|Use these/');
        await sleep(2500);
        fs.writeFileSync(`${shots}/preview-${n}-after.png`, (await win.webContents.capturePage()).toPNG());
        rows.push({prompt: n, seconds, ghosts: g, tested, accepted, after: await ghosts()});
    }
    return rows;
};

module.exports.runPreviewE2E = runPreviewE2E;
