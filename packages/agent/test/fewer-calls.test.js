// Fewer AI calls per request: free plans allow only a few requests per day.
import test from 'node:test';
import assert from 'node:assert/strict';
import {AgentSession, buildTurnMessage, normalizeArgs} from '../src/index.js';

const state = () => ({
    json: {
        targets: [
            {isStage: true, name: 'Stage', variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {},
                currentCostume: 0, costumes: [{name: 'b', dataFormat: 'svg', assetId: 'a', md5ext: 'a.svg'}], sounds: []},
            {isStage: false, name: 'TeRa', variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {},
                currentCostume: 0, costumes: [{name: 'c', dataFormat: 'svg', assetId: 'b', md5ext: 'b.svg'}], sounds: [],
                x: 0, y: 0, size: 100, direction: 90, visible: true}
        ],
        monitors: [], extensions: [], meta: {}
    },
    assets: {'a.svg': '<svg/>', 'b.svg': '<svg/>'}
});
const host = () => {
    const h = {state: state()};
    h.getProject = async () => JSON.parse(JSON.stringify(h.state));
    h.setProject = async s => {
        h.state = s;
    };
    return h;
};
const call = (name, args, id = name) => ({id, name, args});
const scripted = steps => {
    const requests = [];
    return {requests, chat: async request => {
        requests.push(request);
        const step = steps.shift();
        if (!step) throw new Error('one model call too many');
        return {text: '', toolCalls: [], finishReason: 'stop', usage: {inputTokens: 1, outputTokens: 1}, ...step};
    }};
};

test('a reply given with working code ends the turn in ONE model call', async () => {
    const provider = scripted([{toolCalls: [call('add_scripts', {
        sprite: 'TeRa', code: 'when flag clicked // Bắt đầu\nforever\n  move (10) steps\n  if on edge, bounce\nend',
        reply: 'Xong! Bấm cờ xanh để xem TeRa đi qua lại.'
    })]}]);
    const h = host();
    const session = new AgentSession({provider, models: ['m'], host: h, mode: 'auto', pacing: false});
    const result = await session.send('cho TeRa đi qua lại');
    assert.equal(provider.requests.length, 1);
    assert.equal(result.text, 'Xong! Bấm cờ xanh để xem TeRa đi qua lại.');
    assert.equal(result.modified, true);
    assert.equal(provider.requests[0].temperature, 0.2, 'steady answers');
    // The conversation is closed properly for the next turn.
    assert.equal(session.messages[session.messages.length - 1].role, 'assistant');
});

test('the reply does not end the turn when something needs a look (error, warning or a test run)', async () => {
    const provider = scripted([
        {toolCalls: [call('add_scripts', {sprite: 'TeRa', code: 'when flag clicked\nfly (10)', reply: 'Xong!'})]},
        {toolCalls: [call('add_scripts', {sprite: 'TeRa', code: 'when flag clicked\nbroadcast (bắt đầu v)', reply: 'Xong!'}, 'b')]},
        {text: 'Đã sửa xong.'}
    ]);
    const session = new AgentSession({provider, models: ['m'], host: host(), mode: 'auto', pacing: false});
    const result = await session.send('làm gì đó');
    assert.equal(provider.requests.length, 3, 'error -> fix; warning (message nobody receives) -> look again');
    assert.equal(result.text, 'Đã sửa xong.');
});

test('common slips are fixed without another model call, and the model is told once', async () => {
    const provider = scripted([{toolCalls: [call('add_scripts', {
        sprite: 'TeRa',
        code: 'when flag clicked\nforever\n  change y by (-(5))\n  if <(x position) > (180)>\n    point in direction (-90)\n  end\nend\nend',
        reply: 'Xong!'
    })]}]);
    const events = [];
    const session = new AgentSession({provider, models: ['m'], host: host(), mode: 'auto', pacing: false, onEvent: e => events.push(e)});
    await session.send('x');
    assert.equal(provider.requests.length, 1);
    const end = events.find(e => e.type === 'tool_end');
    assert.equal(end.ok, true);
    assert.equal(end.result.fixed.length, 3, end.result.fixed.join('\n'));
    assert.equal(end.result.warnings, undefined);
});

test('arguments under other names are accepted instead of costing a step', () => {
    assert.deepEqual(normalizeArgs('add_scripts', {target: 'TeRa', script: 'say [hi]'}), {target: 'TeRa', script: 'say [hi]', sprite: 'TeRa', code: 'say [hi]'});
    assert.equal(normalizeArgs('replace_script', {sprite: 'A', scriptId: 'x1', code: 'c'}).script_id, 'x1');
});

test('a small project\'s scripts come with the request (no read_scripts step); a big one\'s do not', () => {
    const s = state();
    const small = buildTurnMessage(s, null, null, 'hi', 'vi');
    assert.ok(!small.includes('<scripts>'), 'no scripts, nothing to show');
    s.json.targets[1].blocks = {
        a: {opcode: 'event_whenflagclicked', next: null, parent: null, inputs: {}, fields: {}, shadow: false, topLevel: true, x: 0, y: 0}
    };
    const withScript = buildTurnMessage(s, null, null, 'hi', 'vi');
    assert.match(withScript, /<scripts>\n## TeRa\n\[script id "a"\]\nwhen flag clicked/);
    for (let i = 0; i < 200; i++) {
        s.json.targets[1].blocks[`b${i}`] = {opcode: 'event_whenflagclicked', next: null, parent: null, inputs: {}, fields: {}, shadow: false, topLevel: true, x: 0, y: i};
    }
    assert.ok(!buildTurnMessage(s, null, null, 'hi', 'vi').includes('<scripts>'), 'too long: the model reads what it needs');
});

test('"Done!" without any change gets one reminder; a plain answer to a question does not', async () => {
    const lazy = scripted([
        {text: 'Xong rồi! TeRa sẽ đi theo chuột.'},
        {toolCalls: [call('add_scripts', {sprite: 'TeRa', code: 'when flag clicked\nforever\n  go to (mouse-pointer v)\nend', reply: 'Xong!'})]}
    ]);
    const r1 = await new AgentSession({provider: lazy, models: ['m'], host: host(), mode: 'auto', pacing: false}).send('đi theo chuột');
    assert.equal(r1.modified, true);
    assert.equal(lazy.requests.length, 2);
    const question = scripted([{text: 'Biến giống như một cái hộp để nhớ một con số.'}]);
    await new AgentSession({provider: question, models: ['m'], host: host(), mode: 'auto', pacing: false}).send('biến là gì?');
    assert.equal(question.requests.length, 1);
});

test('code refused with errors and then only words: one reminder that nothing was added', async () => {
    const provider = scripted([
        {toolCalls: [call('add_scripts', {sprite: 'TeRa', code: 'when flag clicked\nfly (3)', reply: 'Xong!'})]},
        {text: 'TeRa sẽ bay lên khi bấm cờ xanh.'},
        {toolCalls: [call('add_scripts', {sprite: 'TeRa', code: 'when flag clicked\nchange y by (30)', reply: 'Xong!'}, 'b')]}
    ]);
    const r = await new AgentSession({provider, models: ['m'], host: host(), mode: 'auto', pacing: false}).send('bay lên');
    assert.equal(r.modified, true);
    assert.ok(provider.requests[2].messages.some(m => typeof m.content === 'string' && /NOTHING was added/.test(m.content)));
});
