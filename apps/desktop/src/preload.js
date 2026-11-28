// Runs before the editor page. Exposes only a tiny, fixed API: secure storage for AI keys.
const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('minidevDesktop', {
    secrets: {
        get: name => ipcRenderer.invoke('minidev:secrets:get', String(name)),
        set: (name, value) => ipcRenderer.invoke('minidev:secrets:set', String(name), String(value || '')),
        delete: name => ipcRenderer.invoke('minidev:secrets:set', String(name), '')
    }
});
