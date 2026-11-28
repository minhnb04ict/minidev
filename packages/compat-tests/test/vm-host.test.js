// The editor's bridge between the assistant and its VM, on the real MiniDev VM (TurboWarp's).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {readScripts, writeScripts} from '@minidev/sb3-dsl';
import {buildFixtureSb3, createMiniDevVM, repoRoot} from './helpers.js';

const {createVmHost} = await import(pathToFileURL(
    path.join(repoRoot, 'packages', 'editor', 'src', 'lib', 'minidev', 'ai', 'vm-host.js')
).href);

test('vm host: reads the project with its assets and writes changes back, keeping the selected sprite', async () => {
    const vm = createMiniDevVM();
    await vm.loadProject(await buildFixtureSb3());
    vm.setEditingTarget(vm.runtime.getSpriteTargetByName('Mèo').id);
    const applying = [];
    const host = createVmHost(vm, {onApplying: busy => applying.push(busy)});

    const state = await host.getProject();
    assert.equal(state.json.targets.length, 2);
    assert.equal(Object.keys(state.assets).length, 2, 'backdrop and costume files');

    const changed = writeScripts(state.json, 'Mèo', 'when this sprite clicked\nsay [Xin chào]');
    assert.deepEqual(changed.errors, []);
    let projectChanged = false;
    vm.runtime.on('PROJECT_CHANGED', () => {
        projectChanged = true;
    });
    await host.setProject({...state, json: changed.project});

    assert.deepEqual(applying, [true, false]);
    assert.equal(vm.editingTarget.getName(), 'Mèo');
    assert.ok(projectChanged, 'the editor is told the project changed (unsaved changes)');
    const after = await host.getProject();
    assert.ok(readScripts(after.json, 'Mèo').some(s => s.text === 'when this sprite clicked\nsay [Xin chào]'));
});
