// The agent's run_project tool, on the official scratch-vm.
import test from 'node:test';
import assert from 'node:assert/strict';
import {writeScripts} from '@minidev/sb3-dsl';
import {createVmRunner, createSprite} from '@minidev/agent';
import {VanillaVM, VanillaStorage, robotProjectState} from './helpers.js';

const run = createVmRunner({VirtualMachine: VanillaVM, Storage: VanillaStorage});

const withScripts = (state, sprite, code) => {
    const result = writeScripts(state.json, sprite, code);
    assert.deepEqual(result.errors, []);
    return {...state, json: result.project};
};

test('run_project reports positions, variables, speech, clones and key presses', async () => {
    let state = robotProjectState();
    state = withScripts(state, 'Robot', `when flag clicked
set [điểm v] to (0)
go to x: (0) y: (0)
say [Bắt đầu!]
create clone of (myself v)
forever
  if <key (left arrow v) pressed?> then
    change x by (-10)
    change [điểm v] by (1)
  end
end`);
    const report = await run(state, {seconds: 1.5, actions: [{at: 0.3, key: 'left arrow', hold: 0.5}]});
    const robot = report.sprites.find(s => s.name === 'Robot');
    assert.ok(robot.x < -50, `robot moved left while the key was held (x = ${robot.x})`);
    assert.ok(Number(report.variables['điểm']) > 5);
    assert.deepEqual(report.said[0].sprite, 'Robot');
    assert.equal(report.said[0].say, 'Bắt đầu!');
    assert.equal(robot.clones, 1);
    assert.equal(report.stillRunning, true, 'the forever loop is still running');
    assert.equal(report.timeline.length, 1);
});

test('run_project clicks sprites, and warns when nothing starts on the green flag', async () => {
    let state = createSprite(robotProjectState(), {
        name: 'Nút',
        svg: '<svg width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" fill="#22b8cf"/></svg>'
    });
    state = withScripts(state, 'Nút', 'when this sprite clicked\nnext costume\nsay [Bấm rồi]');
    const report = await run(state, {seconds: 0.6, actions: [{at: 0.1, click: 'Nút'}, {at: 0.1, click: 'Không có'}]});
    assert.equal(report.sprites.find(s => s.name === 'Nút').saying, 'Bấm rồi');
    assert.ok(report.warnings.some(w => /no "when flag clicked"/.test(w)));
    assert.ok(report.warnings.some(w => /cannot click "Không có"/.test(w)));
});
