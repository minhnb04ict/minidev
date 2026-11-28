// Resolves files of the built editor without letting a URL escape the editor folder.
const path = require('node:path');

/**
 * Folder holding the built editor.
 * - Development: packages/editor/build (made by `npm run build:web`).
 * - Packaged app: <resources>/editor (copied in at packaging time).
 * @param {{isPackaged: boolean, resourcesPath?: string}} options
 * @returns {string}
 */
const getEditorRoot = ({isPackaged, resourcesPath}) => (
    isPackaged ?
        path.join(resourcesPath, 'editor') :
        path.resolve(__dirname, '..', '..', '..', 'packages', 'editor', 'build')
);

/**
 * Maps the path part of a minidev:// URL to a file inside root.
 * Returns null when the path would leave root.
 * @param {string} root Absolute editor folder.
 * @param {string} urlPathname URL pathname, for example "/editor.html".
 * @returns {string|null}
 */
const resolveEditorFile = (root, urlPathname) => {
    let relative;
    try {
        relative = decodeURIComponent(urlPathname);
    } catch (e) {
        return null;
    }
    if (relative === '' || relative === '/') relative = '/editor.html';
    const filePath = path.resolve(root, `.${relative}`);
    const rootWithSep = root.endsWith(path.sep) ? root : root + path.sep;
    if (filePath !== root && !filePath.startsWith(rootWithSep)) return null;
    return filePath;
};

module.exports = {
    getEditorRoot,
    resolveEditorFile
};
