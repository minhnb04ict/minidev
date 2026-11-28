// MiniDev desktop: an Electron window that runs the same editor build as the web app.
const {app, BrowserWindow, net, protocol, shell} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {getEditorRoot, resolveEditorFile} = require('./paths');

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

const isAppUrl = url => url.startsWith(`${APP_ORIGIN}/`) || url === APP_ORIGIN;

const openExternally = url => {
    if (/^https?:\/\//i.test(url)) {
        shell.openExternal(url);
    }
};

const createWindow = () => {
    const win = new BrowserWindow({
        width: 1280,
        height: 800,
        minWidth: 1024,
        minHeight: 640,
        title: 'MiniDev',
        icon: APP_ICON,
        autoHideMenuBar: true,
        webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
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
                hasStage: !!document.querySelector('canvas')
            })`);
            let result = await check();
            for (let i = 0; i < 40 && !(result.hasWorkspace && result.hasStage); i++) {
                await new Promise(resolve => setTimeout(resolve, 500));
                result = await check();
            }
            await new Promise(resolve => setTimeout(resolve, 1500));
            const image = await win.webContents.capturePage();
            fs.writeFileSync(screenshotPath, image.toPNG());
            clearTimeout(timeout);
            // eslint-disable-next-line no-console
            console.log(`SMOKE RESULT ${JSON.stringify(result)}`);
            app.exit(result.hasWorkspace && result.hasStage ? 0 : 1);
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
        createWindow();
        app.on('activate', () => {
            if (BrowserWindow.getAllWindows().length === 0) createWindow();
        });
    });

    app.on('window-all-closed', () => {
        if (process.platform !== 'darwin') app.quit();
    });
}
