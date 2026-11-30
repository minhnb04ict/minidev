import test from 'node:test';
import assert from 'node:assert/strict';
import {readScripts, writeScripts} from '@minidev/sb3-dsl';
import {AgentSession, buildPreview} from '../src/index.js';

const baseState = () => {
    const json = {
        targets: [
            {isStage: true, name: 'Stage', variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {},
                currentCostume: 0, costumes: [{name: 'b', dataFormat: 'svg', assetId: 'a', md5ext: 'a.svg'}], sounds: []},
            {isStage: false, name: 'TeRa', variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {},
                currentCostume: 0, costumes: [{name: 'c', dataFormat: 'svg', assetId: 'b', md5ext: 'b.svg'}], sounds: [],
                x: 0, y: 0, size: 100, direction: 90, visible: true}
        ],
        monitors: [], extensions: [], meta: {}
    };
    let p = writeScripts(json, 'TeRa', 'when flag clicked\nmove (10) steps').project;
    p = writeScripts(p, 'TeRa', 'when this sprite clicked\nsay [Hi]').project;
    return {json: p, assets: {'a.svg': '<svg/>', 'b.svg': '<svg/>'}};
};

const host = state => {
    const h = {state, getProject: async () => JSON.parse(JSON.stringify(h.state)), setProject: async s => {
        h.state = s;
    }};
    return h;
};

test('preview: the new script sits beside the one it replaces; old marked; labels say which is which', async () => {
    const start = baseState();
    const [flagScript, clickScript] = readScripts(start.json, 'TeRa');
    const h = host(start);
    const provider = {chat: async req => {
        if (req.messages.length === 1) {
            return {text: '', toolCalls: [
                {id: '1', name: 'replace_script', args: {sprite: 'TeRa', script_id: flagScript.id,
                    code: 'when flag clicked // Bắt đầu\nforever\n  move (5) steps // Đi chậm hơn\nend'}},
                {id: '2', name: 'add_scripts', args: {sprite: 'TeRa', code: 'when [space v] key pressed // Nhảy\nchange y by (20)'}},
                {id: '3', name: 'delete_script', args: {sprite: 'TeRa', script_id: clickScript.id}}
            ], finishReason: 'tool_calls', usage: {inputTokens: 1, outputTokens: 1}};
        }
        return {text: 'xong', toolCalls: [], finishReason: 'stop', usage: {inputTokens: 1, outputTokens: 1}};
    }};
    const session = new AgentSession({pacing: false, provider, models: ['m'], host: h, mode: 'ask'});
    await session.send('đổi');
    const preview = buildPreview({
        before: session.pendingBefore, draft: session.pendingDraft, scriptLog: session.pendingScriptLog,
        texts: {replaced: 'CŨ', replacing: 'MỚI THAY', newScript: 'MỚI', removed: 'XOÁ'}
    });
    const tera = preview.state.json.targets[1];
    const m = preview.marks.TeRa;
    assert.deepEqual(m.old.sort(), [flagScript.id, clickScript.id].sort(), 'replaced and removed scripts are shown, marked old');
    assert.equal(m.added.length, 2, 'two new scripts');
    assert.equal(preview.pairs.length, 1);
    const pair = preview.pairs[0];
    assert.equal(pair.oldId, flagScript.id);
    assert.equal(tera.blocks[pair.newIds[0]].x - tera.blocks[pair.oldId].x, 720, 'new script to the right of the old one');
    const labels = Object.values(tera.comments).filter(c => !c.blockId).map(c => c.text).sort();
    assert.deepEqual(labels, ['CŨ', 'MỚI', 'MỚI THAY', 'XOÁ']);
    // The draft itself is untouched: the old scripts are gone there, and no labels.
    const draftTera = session.pendingDraft.json.targets[1];
    assert.ok(!draftTera.blocks[flagScript.id]);
    assert.ok(Object.values(draftTera.comments).every(c => c.blockId), 'explanation comments only');
});
