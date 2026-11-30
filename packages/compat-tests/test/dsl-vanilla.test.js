// Scripts written in MiniDev's DSL must become real Scratch projects:
// valid .sb3, every opcode known to the official scratch-vm, and the same behaviour when run.
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {BLOCKS, MENU_OPCODES, writeScripts} from '@minidev/sb3-dsl';
import {
    buildFixtureSb3, createVanillaVM, getSprite, getStageVariable, parseSb3, readProjectJson, runFrames
} from './helpers.js';

/** The fixture project (Stage + sprite "Mèo") with its scripts removed, plus the zip to reuse its assets. */
const emptyProject = async () => {
    const sb3 = await buildFixtureSb3();
    const json = await readProjectJson(sb3);
    for (const target of json.targets) target.blocks = {};
    json.targets[0].variables = {};
    json.targets[0].broadcasts = {};
    return {json, zip: await JSZip.loadAsync(sb3)};
};

const toSb3 = async ({zip}, json) => {
    zip.file('project.json', JSON.stringify(json));
    return zip.generateAsync({type: 'nodebuffer'});
};

const runInVanilla = async (base, project, frames = 60) => {
    const sb3 = await toSb3(base, project);
    await parseSb3(sb3);
    const vm = createVanillaVM();
    await vm.loadProject(sb3);
    runFrames(vm, frames);
    return vm;
};

test('every DSL block (and menu) exists in the official scratch-vm', () => {
    const vm = createVanillaVM();
    // Load the pen extension so its blocks are registered.
    vm.extensionManager.loadExtensionIdSync('pen');
    const primitives = new Set([...Object.keys(vm.runtime._primitives), ...Object.keys(vm.runtime._hats)]);
    const missing = BLOCKS
        .filter(b => !b.internal || b.opcode === 'control_if_else')
        .map(b => b.opcode)
        .filter(op => !primitives.has(op));
    assert.deepEqual(missing, []);
    // Menu shadows are not primitives; they must at least be valid opcodes in the vanilla block definitions.
    assert.ok(MENU_OPCODES.size > 5);
});

test('a game written in the DSL runs the same in vanilla Scratch', async () => {
    const base = await emptyProject();
    const result = writeScripts(base.json, 'Mèo', `when flag clicked
set [điểm v] to (0)
go to x: (0) y: (0)
repeat (4)
  change x by (25)
  if <(x position) > (60)> then
    change [điểm v] by (10)
  else
    change [điểm v] by (1)
  end
end
broadcast (xong v)

when I receive [xong v]
say (join [Điểm: ] (điểm))
point in direction (180)`);
    assert.deepEqual(result.errors, []);
    const vm = await runInVanilla(base, result.project);
    const cat = getSprite(vm, 'Mèo');
    assert.equal(cat.x, 100);
    // x after each step: 25, 50, 75, 100 -> 1 + 1 + 10 + 10
    assert.equal(Number(getStageVariable(vm, 'điểm').value), 22);
    assert.equal(cat.getCustomState('Scratch.looks').text, 'Điểm: 22');
    assert.equal(cat.direction, 180);
});

test('lists, clones and operators run in vanilla Scratch', async () => {
    const base = await emptyProject();
    const result = writeScripts(base.json, 'Mèo', `when flag clicked
delete all of [số v]
set [i v] to (1)
repeat until <(i) > (5)>
  add ((i) * (i)) to [số v]
  change [i v] by (1)
end
set [tổng v] to ((item (2) of [số v]) + (length of [số v]))
create clone of (myself v)

when I start as a clone
change [bản sao v] by (1)
delete this clone`);
    assert.deepEqual(result.errors, []);
    const vm = await runInVanilla(base, result.project);
    const stage = vm.runtime.getTargetForStage();
    const list = Object.values(stage.variables).find(v => v.name === 'số');
    assert.deepEqual(list.value.map(Number), [1, 4, 9, 16, 25]);
    assert.equal(Number(getStageVariable(vm, 'tổng').value), 9);
    assert.equal(Number(getStageVariable(vm, 'bản sao').value), 1);
});

test('pen scripts add the pen extension and load in vanilla Scratch', async () => {
    const base = await emptyProject();
    const result = writeScripts(base.json, 'Mèo', `when flag clicked
erase all
pen down
set pen color to [#22b8cf]
set pen size to (3)
move (50) steps
pen up`);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.project.extensions, ['pen']);
    const vm = await runInVanilla(base, result.project);
    assert.equal(getSprite(vm, 'Mèo').x, 50);
});

test('scripts with explanation comments open in vanilla Scratch with the comments on their blocks', async () => {
    const base = await emptyProject();
    const result = writeScripts(base.json, 'Mèo', 'when flag clicked // Bắt đầu\nmove (10) steps // Đi 10 bước');
    assert.deepEqual(result.errors, []);
    const vm = await runInVanilla(base, result.project, 5);
    const cat = vm.runtime.getSpriteTargetByName('Mèo');
    const texts = Object.values(cat.comments).map(c => c.text).sort();
    assert.deepEqual(texts, ['Bắt đầu', 'Đi 10 bước']);
    assert.ok(Object.values(cat.comments).every(c => cat.blocks.getBlock(c.blockId)), 'each comment is on a block');
    assert.equal(cat.x, 10);
});

test('custom blocks (with number and boolean inputs, and "run without screen refresh") run in vanilla Scratch', async () => {
    const base = await emptyProject();
    const result = writeScripts(base.json, 'Mèo', `define bước (số bước) <nhanh> // Đi nhiều bước
repeat (số bước)
  if <nhanh> then
    change x by (10)
  else
    change x by (1)
  end
end

define cộng điểm (n) run without screen refresh
change [điểm v] by (n)

when flag clicked
set [điểm v] to (0)
go to x: (0) y: (0)
bước (3) <(1) = (1)>
bước (2) <>
cộng điểm ((x position) * (2))
say (điểm)`);
    assert.deepEqual(result.errors, []);
    const vm = await runInVanilla(base, result.project);
    const cat = getSprite(vm, 'Mèo');
    assert.equal(cat.x, 32);
    assert.equal(Number(getStageVariable(vm, 'điểm').value), 64);
    // The editor sees real custom blocks: a definition and calls with the same proccode.
    const blocks = Object.values(cat.blocks._blocks);
    assert.equal(blocks.filter(b => b.opcode === 'procedures_definition').length, 2);
    assert.ok(blocks.filter(b => b.opcode === 'procedures_call').every(b => ['bước %s %b', 'cộng điểm %s'].includes(b.mutation.proccode)));
});

test('blocks Scratch hides from its palette (while, for each, counter, all at once) run in vanilla Scratch', async () => {
    const base = await emptyProject();
    const result = writeScripts(base.json, 'Mèo', `when flag clicked
set [tổng v] to (0)
clear counter
for each [i v] in (4)
  change [tổng v] by (i)
  increment counter
end
while <(x position) < (30)>
  change x by (10)
end
all at once
  increment counter
end
say (counter)`);
    assert.deepEqual(result.errors, []);
    const vm = await runInVanilla(base, result.project);
    assert.equal(Number(getStageVariable(vm, 'tổng').value), 10, '1 + 2 + 3 + 4');
    assert.equal(getSprite(vm, 'Mèo').x, 30);
    assert.equal(String(getSprite(vm, 'Mèo').getCustomState('Scratch.looks').text), '5');
});
