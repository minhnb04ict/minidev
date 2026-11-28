// MiniDev saves .sb3 files with its own VM; vanilla Scratch must open and run them the same way.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildFixtureSb3, collectOpcodes, createMiniDevVM, createVanillaVM, getSprite,
    getStageVariable, parseSb3, readProjectJson, repoRoot, runFrames
} from './helpers.js';

const outputDir = path.join(repoRoot, 'packages', 'compat-tests', 'output');

const saveWithMiniDev = async inputSb3 => {
    const vm = createMiniDevVM();
    await vm.loadProject(inputSb3);
    return Buffer.from(await vm.saveProjectSb3('arraybuffer'));
};

const expectFixtureBehaviour = (vm, label) => {
    const cat = getSprite(vm, 'Mèo');
    assert.ok(cat, `${label}: sprite "Mèo" exists`);
    assert.equal(cat.x, 50, `${label}: moved 5 x 10 steps`);
    assert.equal(Number(getStageVariable(vm, 'điểm').value), 5, `${label}: score counted 5 times`);
    const bubble = cat.getCustomState('Scratch.looks');
    assert.equal(bubble && bubble.text, 'Thắng rồi!', `${label}: broadcast received and said`);
};

test('the fixture itself runs the same in both VMs', async () => {
    const fixture = await buildFixtureSb3();
    for (const [label, vm] of [['MiniDev', createMiniDevVM()], ['vanilla', createVanillaVM()]]) {
        await vm.loadProject(fixture);
        runFrames(vm, 30);
        expectFixtureBehaviour(vm, label);
    }
});

test('a project saved by MiniDev passes the official .sb3 validator', async () => {
    const saved = await saveWithMiniDev(await buildFixtureSb3());
    fs.mkdirSync(outputDir, {recursive: true});
    fs.writeFileSync(path.join(outputDir, 'minidev-saved.sb3'), saved);
    await parseSb3(saved);
});

test('a project saved by MiniDev opens and runs in vanilla scratch-vm', async () => {
    const saved = await saveWithMiniDev(await buildFixtureSb3());
    const vanilla = createVanillaVM();
    await vanilla.loadProject(saved);
    runFrames(vanilla, 30);
    expectFixtureBehaviour(vanilla, 'vanilla after MiniDev save');
});

test('saved projects only use opcodes that vanilla Scratch knows', async () => {
    const saved = await saveWithMiniDev(await buildFixtureSb3());
    const json = await readProjectJson(saved);
    const vanilla = createVanillaVM();
    const known = new Set([
        ...Object.keys(vanilla.runtime._primitives),
        ...Object.keys(vanilla.runtime._hats)
    ]);
    // Shadow/menu opcodes are not primitives; they are recognised by their category prefix.
    const isShadowOrMenu = op => /_menu$|^(math|text|colour|event_broadcast_menu)/.test(op) || op.includes('_menu_');
    const unknown = [...collectOpcodes(json)].filter(op => !known.has(op) && !isShadowOrMenu(op));
    assert.deepEqual(unknown, []);
});

test('saved projects are marked as made with MiniDev', async () => {
    const saved = await saveWithMiniDev(await buildFixtureSb3());
    const json = await readProjectJson(saved);
    assert.equal(json.meta.platform && json.meta.platform.name, 'MiniDev');
});

test('TurboWarp settings in a loaded project are forced back to Scratch values', async () => {
    const fixture = await buildFixtureSb3({
        turboWarpConfig: {
            framerate: 60,
            interpolation: true,
            width: 640,
            height: 480,
            runtimeOptions: {maxClones: 99999, miscLimits: false, fencing: false}
        }
    });
    const vm = createMiniDevVM();
    await vm.loadProject(fixture);
    const runtime = vm.runtime;
    assert.equal(runtime.frameLoop.framerate, 30);
    assert.equal(runtime.interpolationEnabled, false);
    assert.equal(runtime.stageWidth, 480);
    assert.equal(runtime.stageHeight, 360);
    assert.equal(runtime.runtimeOptions.maxClones, 300);
    assert.equal(runtime.runtimeOptions.miscLimits, true);
    assert.equal(runtime.runtimeOptions.fencing, true);
});

test('settings changed from the UI stay at Scratch values', () => {
    const vm = createMiniDevVM();
    vm.setFramerate(60);
    vm.setInterpolation(true);
    vm.setStageSize(640, 480);
    vm.setRuntimeOptions({maxClones: Infinity, fencing: false});
    assert.equal(vm.runtime.frameLoop.framerate, 30);
    assert.equal(vm.runtime.interpolationEnabled, false);
    assert.equal(vm.runtime.stageWidth, 480);
    assert.equal(vm.runtime.runtimeOptions.maxClones, 300);
    assert.equal(vm.runtime.runtimeOptions.fencing, true);
});
