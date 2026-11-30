// MiniDev desktop: an Electron window that runs the same editor build as the web app.
const {app, BrowserWindow, ipcMain, net, protocol, safeStorage, shell} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {getEditorRoot, resolveEditorFile} = require('./paths');
const {createSecretStore} = require('./secrets');

const SCHEME = 'minidev';
const APP_ORIGIN = `${SCHEME}://app`;

// Serve the editor from a privileged custom scheme instead of file:// so that
// fetch, workers and storage behave like they do on the web.
protocol.registerSchemesAsPrivileged([{
    scheme: SCHEME,
    privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true
    }
}]);

// Window and taskbar icon (same artwork as assets/brand/logo.svg).
const APP_ICON = path.join(__dirname, '..', 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png');

// Windows groups taskbar buttons and shows the icon by this id.
if (process.platform === 'win32') app.setAppUserModelId('org.minidev.desktop');

const editorRoot = getEditorRoot({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath
});

const registerEditorProtocol = () => {
    protocol.handle(SCHEME, request => {
        const url = new URL(request.url);
        const filePath = url.host === 'app' ? resolveEditorFile(editorRoot, url.pathname) : null;
        if (!filePath || !fs.existsSync(filePath)) {
            return new Response('Not found', {status: 404});
        }
        return net.fetch(pathToFileURL(filePath).toString());
    });
};

// AI keys, encrypted by the operating system. Only the editor page may ask for them.
const registerSecrets = () => {
    const store = createSecretStore({file: path.join(app.getPath('userData'), 'secrets.json'), safeStorage});
    const fromEditor = event => isAppUrl(event.senderFrame ? event.senderFrame.url : '');
    ipcMain.handle('minidev:secrets:get', (event, name) => (fromEditor(event) ? store.get(name) : ''));
    ipcMain.handle('minidev:secrets:set', (event, name, value) => (fromEditor(event) ? store.set(name, value) : false));
};

const isAppUrl = url => url.startsWith(`${APP_ORIGIN}/`) || url === APP_ORIGIN;

const openExternally = url => {
    if (/^https?:\/\//i.test(url)) {
        shell.openExternal(url);
    }
};

const createWindow = () => {
    // MINIDEV_WINDOW_SIZE=1024x700 lets tests try small screens.
    const [width, height] = (process.env.MINIDEV_WINDOW_SIZE || '1280x800').split('x').map(Number);
    const win = new BrowserWindow({
        width,
        height,
        // Sizes are for the page, not the window frame: the editor needs at least 1024 px of page.
        useContentSize: true,
        minWidth: 1024,
        minHeight: 640,
        title: 'MiniDev',
        icon: APP_ICON,
        autoHideMenuBar: true,
        webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            preload: path.join(__dirname, 'preload.js'),
            // Automated checks take screenshots of a window that is not focused: keep it painting.
            backgroundThrottling: !Object.keys(process.env).some(k => /^MINIDEV_(E2E|SMOKE)/.test(k))
        }
    });

    // Links to other sites open in the user's browser, never inside the app.
    win.webContents.setWindowOpenHandler(({url}) => {
        if (isAppUrl(url)) return {action: 'allow'};
        openExternally(url);
        return {action: 'deny'};
    });
    win.webContents.on('will-navigate', (event, url) => {
        if (!isAppUrl(url)) {
            event.preventDefault();
            openExternally(url);
        }
    });

    win.loadURL(`${APP_ORIGIN}/editor.html`);
    if (process.env.MINIDEV_SMOKE_TEST) runSmokeTest(win, process.env.MINIDEV_SMOKE_TEST);
    if (process.env.MINIDEV_E2E_PREVIEW) {
        // Local check of the preview of Devi's changes (needs a key): MINIDEV_E2E_PREVIEW=agnes
        win.webContents.once('did-finish-load', async () => {
            const {runPreviewE2E} = require('./e2e');
            const provider = process.env.MINIDEV_E2E_PREVIEW;
            const rows = await runPreviewE2E(win, {
                provider,
                apiKey: (provider === 'agnes' ? (process.env.AGNES_API_KEY || process.env.Agnes_API_KEY) : process.env.GEMINI_API_KEY) || '',
                shots: process.env.MINIDEV_E2E_SHOTS || '.',
                prompts: [
                    'Khi bấm cờ xanh, cho TeRa đi qua lại trên sân khấu, chạm cạnh thì quay lại. Thêm một đoạn: khi bấm vào TeRa thì TeRa nói Xin chào.',
                    'Sửa đoạn đi qua lại: cho TeRa đi nhanh gấp đôi và đổi trang phục mỗi bước để trông như đang đi bộ. Giữ nguyên đoạn nói Xin chào.'
                ]
            });
            // eslint-disable-next-line no-console
            for (const row of rows) console.log(`PREVIEW ${JSON.stringify(row)}`);
            app.exit(0);
        });
    }
    if (process.env.MINIDEV_E2E_COSTUME) {
        // Local check of Devi in the Costumes tab (needs a picture provider key): MINIDEV_E2E_COSTUME=agnes
        win.webContents.once('did-finish-load', async () => {
            const {runCostumeE2E} = require('./e2e');
            const provider = process.env.MINIDEV_E2E_COSTUME;
            const rows = await runCostumeE2E(win, {
                provider,
                apiKey: (provider === 'agnes' ? (process.env.AGNES_API_KEY || process.env.Agnes_API_KEY) : process.env.GEMINI_API_KEY) || '',
                shots: process.env.MINIDEV_E2E_SHOTS || '.',
                steps: [
                    {action: 'add', text: 'nhảy lên cao, hai tay giơ lên vui vẻ'},
                    {action: 'edit', text: 'đổi kính bảo hộ thành màu đỏ'}
                ]
            });
            // eslint-disable-next-line no-console
            for (const row of rows) console.log(`COSTUME ${JSON.stringify(row)}`);
            app.exit(0);
        });
    }
    if (process.env.MINIDEV_E2E_LAYOUT) {
        // Local/CI check of the responsive layout: MINIDEV_E2E_LAYOUT=1100x700,1366x768,...
        win.webContents.once('did-finish-load', async () => {
            const {runLayoutE2E} = require('./e2e');
            const sizes = process.env.MINIDEV_E2E_LAYOUT.split(',').map(s => s.split('x').map(Number));
            const rows = await runLayoutE2E(win, sizes);
            // eslint-disable-next-line no-console
            for (const row of rows) console.log(`LAYOUT ${JSON.stringify(row)}`);
            app.exit(rows.some(r => r.overflow && r.window >= 1024) || rows.some(r => r.share > 51) ? 1 : 0);
        });
    }
    if (process.env.MINIDEV_E2E_SETTINGS) {
        // Local check of the "Test connection" button: MINIDEV_E2E_SETTINGS=<provider>[,<model>]
        win.webContents.once('did-finish-load', async () => {
            const {runSettingsTestE2E} = require('./e2e');
            const [provider, model] = process.env.MINIDEV_E2E_SETTINGS.split(',');
            const KEYS = {agnes: process.env.AGNES_API_KEY || process.env.Agnes_API_KEY, gemini: process.env.GEMINI_API_KEY};
            const apiKey = KEYS[provider] || process.env.MINIDEV_E2E_FAKE_KEY || '';
            const text = await runSettingsTestE2E(win, {provider, apiKey, model: model || ''});
            // eslint-disable-next-line no-console
            console.log(`E2E SETTINGS ${JSON.stringify(text)}`);
            app.exit(0);
        });
    }
    if (process.env.MINIDEV_E2E_CONSOLE) {
        // E2E diagnostics: the page's warnings and errors in this terminal.
        win.webContents.on('console-message', (event, level, message) => {
            // eslint-disable-next-line no-console
            if (level >= 2) console.log(`RENDERER ${message}`);
        });
    }
    if (process.env.MINIDEV_E2E_PROMPT) {
        // Local check of the AI buddy with a real provider (see e2e.js).
        win.webContents.once('did-finish-load', async () => {
            const {runAssistantE2E} = require('./e2e');
            try {
                const result = await runAssistantE2E(win, {
                    prompt: process.env.MINIDEV_E2E_PROMPT,
                    provider: process.env.MINIDEV_E2E_PROVIDER || 'gemini',
                    apiKey: (process.env.MINIDEV_E2E_PROVIDER === 'agnes' ?
                        (process.env.AGNES_API_KEY || process.env.Agnes_API_KEY) :
                        process.env.GEMINI_API_KEY) || '',
                    screenshot: process.env.MINIDEV_E2E_SCREENSHOT || 'minidev-e2e.png'
                });
                // eslint-disable-next-line no-console
                console.log(`E2E RESULT ${JSON.stringify(result)}`);
                app.exit(result.accepted && result.blocksAfter > result.blocksBefore ? 0 : 1);
            } catch (e) {
                // eslint-disable-next-line no-console
                console.error(`E2E FAIL ${e.stack || e}`);
                app.exit(1);
            }
        });
    }
    return win;
};

// Smoke test (used by CI and developers): MINIDEV_SMOKE_TEST=<screenshot.png> npm run desktop
// Waits for the editor, checks that it rendered, saves a screenshot and exits (code 1 on failure).
const runSmokeTest = (win, screenshotPath) => {
    const fail = message => {
        // eslint-disable-next-line no-console
        console.error(`SMOKE FAIL: ${message}`);
        app.exit(1);
    };
    const timeout = setTimeout(() => fail('editor did not load within 60 seconds'), 60000);
    win.webContents.on('did-fail-load', (_e, code, description) => fail(`load failed: ${code} ${description}`));
    win.webContents.once('did-finish-load', async () => {
        try {
            const check = async () => win.webContents.executeJavaScript(`({
                title: document.title,
                lang: document.documentElement.lang,
                hasWorkspace: !!document.querySelector('.blocklyWorkspace'),
                hasStage: !!document.querySelector('canvas'),
                hasAssistant: !!document.querySelector('[data-minidev="assistant"], [data-minidev="assistant-open"]'),
                pageOverflows: document.documentElement.scrollHeight > window.innerHeight + 1 ||
                    document.documentElement.scrollWidth > window.innerWidth + 1,
                size: [window.innerWidth, window.innerHeight, document.documentElement.scrollWidth, document.documentElement.scrollHeight],
                columns: ['editorWrapper', 'stageAndTargetWrapper'].map(name => {
                    const el = document.querySelector('[class*="gui_' + name.replace(/[A-Z]/g, c => '-' + c.toLowerCase()) + '_"]');
                    return el ? Math.round(el.getBoundingClientRect().width) : null;
                }).concat([(document.querySelector('[data-minidev="assistant"]') || {getBoundingClientRect: () => ({width: 0})}).getBoundingClientRect().width])
            })`);
            let result = await check();
            for (let i = 0; i < 40 && !(result.hasWorkspace && result.hasStage && result.hasAssistant); i++) {
                await new Promise(resolve => setTimeout(resolve, 500));
                result = await check();
            }
            await new Promise(resolve => setTimeout(resolve, 1500));
            const image = await win.webContents.capturePage();
            fs.writeFileSync(screenshotPath, image.toPNG());
            clearTimeout(timeout);
            // eslint-disable-next-line no-console
            console.log(`SMOKE RESULT ${JSON.stringify(result)}`);
            // Below 1024 px of page the Scratch editor itself scrolls; overflow only counts above that.
            const overflowCounts = result.pageOverflows && result.size[0] >= 1024;
            app.exit(result.hasWorkspace && result.hasStage && result.hasAssistant && !overflowCounts ? 0 : 1);
        } catch (e) {
            fail(e.stack || String(e));
        }
    });
};

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.on('second-instance', () => {
        const [win] = BrowserWindow.getAllWindows();
        if (win) {
            if (win.isMinimized()) win.restore();
            win.focus();
        }
    });

    app.whenReady().then(() => {
        if (!fs.existsSync(resolveEditorFile(editorRoot, '/editor.html'))) {
            // eslint-disable-next-line no-console
            console.error(`MiniDev: editor build not found in ${editorRoot}. Run "npm run build:web" first.`);
        }
        registerEditorProtocol();
        registerSecrets();
        createWindow();
        app.on('activate', () => {
            if (BrowserWindow.getAllWindows().length === 0) createWindow();
        });
    });

    app.on('window-all-closed', () => {
        if (process.platform !== 'darwin') app.quit();
    });
}
