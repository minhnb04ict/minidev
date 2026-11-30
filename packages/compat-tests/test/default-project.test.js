// The default project names its costumes by md5; a stale hash would make TeRa fail to load.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {repoRoot} from './helpers.js';

const dir = path.join(repoRoot, 'packages', 'editor', 'src', 'lib', 'default-project');
const md5 = file => createHash('md5').update(fs.readFileSync(path.join(dir, file))).digest('hex');
const source = fs.readFileSync(path.join(dir, 'project-data.js'), 'utf8');
const declared = name => (source.match(new RegExp(`${name} = '([0-9a-f]{32})'`)) || [])[1];

test('TeRa costume hashes in project-data.js match the PNG files', () => {
    assert.equal(declared('TERA_A_MD5'), md5('tera-a.png'));
    assert.equal(declared('TERA_B_MD5'), md5('tera-b.png'));
});
