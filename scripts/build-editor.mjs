// Builds the editor (packages/editor) for production into packages/editor/build.
// Kept as a Node script so that environment variables work the same on Windows, macOS and Linux.
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const editorDir = path.join(root, 'packages', 'editor');

const result = spawnSync('npm', ['run', 'build'], {
    cwd: editorDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: {
        ...process.env,
        NODE_ENV: 'production',
        CI: 'true'
    }
});

process.exit(result.status ?? 1);
