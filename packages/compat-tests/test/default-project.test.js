// The default project names its costumes by md5; a stale hash would make the robot fail to load.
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

test('robot costume hashes in project-data.js match the SVG files', () => {
    assert.equal(declared('ROBOT_A_MD5'), md5('robot-a.svg'));
    assert.equal(declared('ROBOT_B_MD5'), md5('robot-b.svg'));
});
