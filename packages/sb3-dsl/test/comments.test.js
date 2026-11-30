import test from 'node:test';
import assert from 'node:assert/strict';
import {compile, readScripts, writeScripts, deleteScript} from '../src/index.js';
import {splitTrailingComment} from '../src/parser.js';

let n = 0;
const ids = () => `c${n++}`;

const project = () => ({
    targets: [
        {isStage: true, name: 'Stage', variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {}, costumes: [{name: 'b'}], sounds: []},
        {isStage: false, name: 'Robot', variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {}, costumes: [{name: 'r'}], sounds: []}
    ],
    extensions: [],
    meta: {}
});

test('a trailing "// ..." is split off only outside brackets and after a space', () => {
    assert.deepEqual(splitTrailingComment('move (10) steps // đi sang phải'), {code: 'move (10) steps', comment: 'đi sang phải'});
    assert.deepEqual(splitTrailingComment('say [http://x.org] // link'), {code: 'say [http://x.org]', comment: 'link'});
    assert.deepEqual(splitTrailingComment('say [a // b]'), {code: 'say [a // b]', comment: null});
});

test('trailing comments become Scratch comments on their blocks, beside the script, and read back', () => {
    const text = `when flag clicked // Bắt đầu khi bấm cờ xanh
forever
  move (10) steps // Mỗi lần lặp đi 10 bước
  if on edge, bounce // Chạm mép thì quay lại
end`;
    const r = compile(text, {}, {idGenerator: ids, x: 100, y: 50});
    assert.deepEqual(r.errors, []);
    const comments = Object.values(r.comments);
    assert.equal(comments.length, 3);
    const move = Object.entries(r.blocks).find(([, b]) => b.opcode === 'motion_movesteps');
    const moveComment = r.comments[move[1].comment];
    assert.equal(moveComment.blockId, move[0]);
    assert.equal(moveComment.text, 'Mỗi lần lặp đi 10 bước');
    assert.equal(moveComment.x, 480, 'to the right of the script');
    assert.equal(moveComment.y, 50 + 96, 'level with its line');

    const written = writeScripts(project(), 'Robot', text, {idGenerator: ids});
    assert.equal(readScripts(written.project, 'Robot')[0].text, text, 'comments round-trip');
});

test('replacing or deleting a script removes its comments too', () => {
    const p = writeScripts(project(), 'Robot', 'when flag clicked // a\nmove (1) steps // b', {idGenerator: ids}).project;
    const [script] = readScripts(p, 'Robot');
    const replaced = writeScripts(p, 'Robot', 'when this sprite clicked // c', {mode: 'replace', scriptId: script.id, idGenerator: ids}).project;
    assert.deepEqual(Object.values(replaced.targets[1].comments).map(c => c.text), ['c']);
    const deleted = deleteScript(replaced, 'Robot', readScripts(replaced, 'Robot')[0].id);
    assert.deepEqual(deleted.targets[1].comments, {});
});
