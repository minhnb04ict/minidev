// The accuracy benchmark's judge must be fair: a right solution to each of its 25 requests is judged right
// (on the official scratch-vm). Runs offline, without any AI.
import test from 'node:test';
import assert from 'node:assert/strict';
import {writeScripts} from '@minidev/sb3-dsl';
import {createSprite} from '@minidev/agent';
import {REQUESTS, judge} from '../bench/accuracy.mjs';
import {defaultProjectState} from './helpers.js';

const BALL = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="18" fill="#e33"/></svg>';

/** A right answer per request: [sprite, code] pairs (or a function for special cases). */
const SOLUTIONS = [
    [['TeRa', 'when flag clicked\nforever\n  move (10) steps\n  if on edge, bounce\nend']],
    [['TeRa', 'when flag clicked\ngo to x: (0) y: (0)\nglide (2) secs to x: (200) y: (150)']],
    [['TeRa', 'when flag clicked\nforever\n  go to (mouse-pointer v)\nend']],
    [['TeRa', 'when [left arrow v] key pressed\nchange x by (-10)\n\nwhen [right arrow v] key pressed\nchange x by (10)']],
    [['TeRa', 'when flag clicked\nset [số lần v] to (0)\n\nwhen [space v] key pressed\nchange [số lần v] by (1)\nsay (số lần)']],
    [['TeRa', 'when flag clicked\nsay [Xin chào!] for (2) seconds\nsay [Mình là TeRa]']],
    [['TeRa', 'when flag clicked\nforever\n  next costume\n  wait (0.5) seconds\nend']],
    [['TeRa', 'when flag clicked\nset size to (50) %\nrepeat (10)\n  change size by (10)\n  wait (0.1) seconds\nend']],
    [['TeRa', 'when this sprite clicked\nrepeat (10)\n  change [ghost v] effect by (10)\n  wait (0.1) seconds\nend\nclear graphic effects']],
    [['TeRa', 'when flag clicked\nset [còn lại v] to (5)\nrepeat (5)\n  say (còn lại)\n  wait (1) seconds\n  change [còn lại v] by (-1)\nend\nsay [Hết giờ!]']],
    [['TeRa', 'when flag clicked\nreset timer\nwait until <(timer) > (3)>\nsay [3 giây rồi!]']],
    [['TeRa', 'when flag clicked\nset [điểm v] to (0)\n\nwhen this sprite clicked\nchange [điểm v] by (1)\nsay (điểm)']],
    [['TeRa', 'when flag clicked\nset [tổng v] to (0)\nset [i v] to (1)\nrepeat (10)\n  change [tổng v] by (i)\n  change [i v] by (1)\nend\nsay (tổng)']],
    [['TeRa', 'when this sprite clicked\nsay (pick random (1) to (6))']],
    [['TeRa', 'when flag clicked\nset [điểm v] to (15)\nif <(điểm) > (10)> then\n  say [Thắng rồi!]\nelse\n  say [Cố lên!]\nend']],
    [['TeRa', 'when flag clicked\ndelete all of [trái cây v]\nadd [táo] to [trái cây v]\nadd [cam] to [trái cây v]\nadd [chuối] to [trái cây v]\nsay (length of [trái cây v])']],
    [['TeRa', 'when flag clicked\nask [Bạn tên gì?] and wait\nsay (join [Xin chào ] (answer))']],
    [['TeRa', 'when flag clicked\nrepeat (3)\n  create clone of (myself v)\nend\n\nwhen I start as a clone\ngo to (random position v)']],
    [['TeRa', 'when [space v] key pressed\nbroadcast (đổi màu v)\n\nwhen I receive [đổi màu v]\nchange [color v] effect by (25)']],
    [['TeRa', 'define nhảy (độ cao)\nchange y by (độ cao)\nwait (0.3) seconds\nchange y by ((0) - (độ cao))\n\nwhen [space v] key pressed\nnhảy (50)']],
    [['TeRa', 'define vẽ hình vuông (cạnh)\npen down\nrepeat (4)\n  move (cạnh) steps\n  turn right (90) degrees\nend\npen up\n\nwhen flag clicked\nvẽ hình vuông (80)']],
    [['TeRa', 'when flag clicked\nerase all\npen down\nrepeat (4)\n  move (100) steps\n  turn right (90) degrees\nend\npen up']],
    // "Twice as fast": the one script is replaced, not added to.
    state => {
        const [script] = state.json.targets[1].blocks ? Object.entries(state.json.targets[1].blocks).filter(([, b]) => b.topLevel) : [];
        return {...state, json: writeScripts(state.json, 'TeRa', 'when flag clicked\nforever\n  move (10) steps\n  if on edge, bounce\nend',
            {mode: 'replace', scriptId: script[0]}).project};
    },
    state => {
        const withBall = createSprite(state, {name: 'Bóng', svg: BALL, y: 150});
        return {...withBall, json: writeScripts(withBall.json, 'Bóng', 'when flag clicked\ngo to x: (0) y: (150)\nrepeat (30)\n  change y by (-10)\nend').project};
    },
    [['Stage', 'when flag clicked\nset [thời gian v] to (0)\nforever\n  wait (1) seconds\n  change [thời gian v] by (1)\nend']]
];

test('the benchmark has 25 requests, each with a right solution here', () => {
    assert.equal(REQUESTS.length, 25);
    assert.equal(SOLUTIONS.length, 25);
});

for (const [i, request] of REQUESTS.entries()) {
    test(`benchmark #${i + 1} (${request.area}): a right solution is judged right`, async () => {
        let state = defaultProjectState();
        if (request.setup) state = {...state, json: writeScripts(state.json, request.setup.sprite, request.setup.code).project};
        const solution = SOLUTIONS[i];
        if (typeof solution === 'function') {
            state = solution(state);
        } else {
            for (const [sprite, code] of solution) {
                const result = writeScripts(state.json, sprite, code);
                assert.deepEqual(result.errors, [], `solution #${i + 1} compiles`);
                state = {...state, json: result.project};
            }
        }
        const verdict = await judge(request, state);
        assert.deepEqual(verdict.problems, [], request.prompt);
        if (request.expect) assert.equal(verdict.behaviour, true);
    });
}
