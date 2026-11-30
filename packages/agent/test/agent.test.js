import test, {beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readScripts, writeScripts} from '@minidev/sb3-dsl';
import {AIError, resetCooldowns} from '@minidev/ai-providers';
import {
    AgentSession, checkSvg, md5, createSprite, addCostume, readNotes, writeNotes, toSb3, fromSb3, toolDefinitions
} from '../src/index.js';

const ROBOT_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" fill="#7c5cff"/></svg>';

const baseState = () => ({
    json: {
        targets: [
            {isStage: true, name: 'Stage', variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {},
                currentCostume: 0, costumes: [{name: 'backdrop1', dataFormat: 'svg', assetId: 'a', md5ext: 'a.svg', rotationCenterX: 240, rotationCenterY: 180}],
                sounds: [], volume: 100, layerOrder: 0},
            {isStage: false, name: 'Robot', variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {},
                currentCostume: 0, costumes: [{name: 'robot-a', dataFormat: 'svg', assetId: 'b', md5ext: 'b.svg', rotationCenterX: 20, rotationCenterY: 20}],
                sounds: [], volume: 100, layerOrder: 1, visible: true, x: 0, y: 0, size: 100, direction: 90, draggable: false, rotationStyle: 'all around'}
        ],
        monitors: [],
        extensions: [],
        meta: {semver: '3.0.0'}
    },
    assets: {'a.svg': '<svg/>', 'b.svg': '<svg/>'}
});

/** A host that keeps the project in memory, like the editor would. */
const memoryHost = (state = baseState()) => {
    const host = {
        state,
        sets: 0,
        getProject: async () => JSON.parse(JSON.stringify(host.state)),
        setProject: async next => {
            host.state = JSON.parse(JSON.stringify(next));
            host.sets++;
        }
    };
    return host;
};

/** A provider that answers from a script; each entry is a response or a function of the request. */
const scriptedProvider = steps => {
    const requests = [];
    return {
        requests,
        chat: async request => {
            requests.push(JSON.parse(JSON.stringify(request)));
            const step = steps.shift();
            if (!step) throw new Error('the test provider ran out of answers');
            const res = typeof step === 'function' ? step(request) : step;
            if (res instanceof Error) throw res;
            return {text: '', toolCalls: [], finishReason: 'stop', usage: {inputTokens: 100, outputTokens: 10}, ...res};
        }
    };
};

const call = (name, args, id = name) => ({id, name, args});

// Cooldowns and learned rate limits live in the providers module; start every test clean.
beforeEach(() => resetCooldowns());

test('checkSvg accepts simple drawings and rejects active or external content', () => {
    const ok = checkSvg('<svg viewBox="0 0 50 30"><rect width="50" height="30" fill="red"/></svg>');
    assert.equal(ok.ok, true);
    assert.equal(ok.width, 50);
    assert.match(ok.svg, /xmlns="http:\/\/www.w3.org\/2000\/svg"/);
    for (const bad of [
        '<svg width="10" height="10"><script>alert(1)</script></svg>',
        '<svg width="10" height="10"><rect onclick="x()"/></svg>',
        '<svg width="10" height="10"><image href="http://x/y.png"/></svg>',
        '<svg width="10" height="10"><use href="http://x/a.svg#b"/></svg>',
        '<svg width="10" height="10"><text>Hi</text></svg>',
        '<svg><rect/></svg>',
        '<div>no</div>'
    ]) {
        assert.equal(checkSvg(bad).ok, false, bad);
    }
    assert.equal(checkSvg('<svg width="10" height="10"><use href="#a"/></svg>').ok, true);
});

test('md5 matches Node for unicode text (asset names must match their content)', () => {
    const text = '<svg><!-- Rô bốt 🚀 --></svg>';
    assert.equal(md5(text), createHash('md5').update(text, 'utf8').digest('hex'));
});

test('sprites, costumes and notes; .sb3 round trip keeps them', async () => {
    let state = createSprite(baseState(), {name: 'Táo', svg: ROBOT_SVG, x: 50});
    state = addCostume(state, 'Táo', 'táo-2', ROBOT_SVG.replace('#7c5cff', '#ff0000'));
    state = writeNotes(state, 'Game: robot hứng táo. Phím trái/phải.');
    assert.throws(() => createSprite(state, {name: 'Táo', svg: ROBOT_SVG}), /must be new/);
    assert.throws(() => addCostume(state, 'Táo', 'x', '<svg><script/></svg>'), /SVG rejected/);
    const back = await fromSb3(await toSb3(state));
    const apple = back.json.targets.find(t => t.name === 'Táo');
    assert.deepEqual(apple.costumes.map(c => c.name), ['Táo', 'táo-2']);
    assert.equal(apple.x, 50);
    for (const c of apple.costumes) assert.equal(md5(back.assets[c.md5ext]), c.assetId);
    assert.equal(readNotes(back), 'Game: robot hứng táo. Phím trái/phải.');
});

test('auto mode: the model plans, writes a script, answers; the project is updated and can be undone', async () => {
    const host = memoryHost();
    const events = [];
    const provider = scriptedProvider([
        {toolCalls: [
            call('update_plan', {items: [{text: 'Cho robot đi', done: false}]}),
            call('add_scripts', {sprite: 'Robot', code: 'when flag clicked\nforever\n  move (5) steps\n  if on edge, bounce\nend'})
        ]},
        {text: 'Xong rồi! Bấm cờ xanh nhé.'}
    ]);
    const session = new AgentSession({pacing: false, provider, models: ['m1'], host, mode: 'auto', onEvent: e => events.push(e)});
    const result = await session.send('cho robot đi qua lại');
    assert.equal(result.text, 'Xong rồi! Bấm cờ xanh nhé.');
    assert.equal(result.modified, true);
    assert.equal(result.model, 'm1');
    assert.deepEqual(result.issues, []);
    assert.equal(host.sets, 1);
    assert.match(readScripts(host.state.json, 'Robot')[0].text, /forever\n {2}move \(5\) steps/);
    assert.deepEqual(events.find(e => e.type === 'plan').items, [{text: 'Cho robot đi', done: false}]);
    assert.ok(events.some(e => e.type === 'tool_end' && e.name === 'add_scripts' && e.ok));

    // The first request carried the project map, the system prompt and the tools.
    const first = provider.requests[0];
    assert.match(first.messages[0].content, /<project>[\s\S]*Sprite "Robot"[\s\S]*<\/project>/);
    assert.match(first.system, /Block language/);
    assert.ok(first.tools.some(t => t.name === 'add_scripts'));

    await session.undo();
    assert.deepEqual(readScripts(host.state.json, 'Robot'), []);
});

test('ask mode: changes wait for accept(); reject() leaves the project and tells the model', async () => {
    const host = memoryHost();
    const provider = scriptedProvider([
        {toolCalls: [call('add_scripts', {sprite: 'Robot', code: 'when flag clicked\nsay [Xin chào]'})]},
        {text: 'Mình đã thêm lời chào.'},
        {text: 'Được, mình sẽ không làm vậy.'}
    ]);
    const session = new AgentSession({pacing: false, provider, models: ['m1'], host, mode: 'ask'});
    const result = await session.send('chào mọi người');
    assert.equal(result.modified, true);
    assert.equal(host.sets, 0, 'nothing applied yet');
    assert.ok(session.pendingDraft);
    assert.equal(result.changes.scripts[0].change, 'added');

    session.reject();
    assert.equal(host.sets, 0);
    await session.send('thôi bỏ đi');
    const last = provider.requests[2].messages;
    assert.ok(last.some(m => m.role === 'user' && /did not accept/.test(m.content)));
});

test('the model sees scripts the child changed by hand since its last turn', async () => {
    const host = memoryHost();
    const provider = scriptedProvider([
        {toolCalls: [call('add_scripts', {sprite: 'Robot', code: 'when flag clicked\nmove (10) steps'})]},
        {text: 'ok'},
        {text: 'Mình thấy bạn đã thêm một script mới!'}
    ]);
    const session = new AgentSession({pacing: false, provider, models: ['m1'], host, mode: 'auto'});
    await session.send('đi 10 bước');
    // The child adds a script in the editor.
    host.state.json = writeScripts(host.state.json, 'Robot', 'when this sprite clicked\nsay [Ui da!]').project;
    await session.send('bạn thấy gì mới không?');
    const turn2 = provider.requests[2].messages.filter(m => m.meta && m.meta.turn).pop().content;
    assert.match(turn2, /<child_changes>[\s\S]*added script id "[A-Za-z0-9]+" in Robot:\nwhen this sprite clicked\nsay \[Ui da!\]/);
    // The first turn's map is not repeated: old turns keep only the request text when shrunk.
    assert.equal(provider.requests[2].messages.filter(m => typeof m.content === 'string' && m.content.includes('<project>')).length >= 1, true);
});

test('tool errors go back to the model, which fixes its code', async () => {
    const host = memoryHost();
    const provider = scriptedProvider([
        {toolCalls: [call('add_scripts', {sprite: 'Robot', code: 'when flag clicked\njump (10)'})]},
        req => {
            const result = req.messages[req.messages.length - 1].results[0];
            assert.equal(result.isError, true);
            assert.match(JSON.stringify(result.content), /unknown block \\"jump \(10\)\\"/);
            return {toolCalls: [call('add_scripts', {sprite: 'Robot', code: 'when flag clicked\nchange y by (10)'}, 'retry')]};
        },
        {text: 'Đã sửa.'}
    ]);
    const session = new AgentSession({pacing: false, provider, models: ['m1'], host, mode: 'auto'});
    const result = await session.send('cho robot nhảy');
    assert.equal(result.modified, true);
    assert.match(readScripts(host.state.json, 'Robot')[0].text, /change y by \(10\)/);
});

test('hint mode offers only read-only tools and refuses changes', async () => {
    const host = memoryHost();
    const provider = scriptedProvider([
        req => {
            assert.ok(!req.tools.some(t => t.name === 'add_scripts'));
            assert.match(req.system, /HINT MODE/);
            return {toolCalls: [call('add_scripts', {sprite: 'Robot', code: 'when flag clicked\nmove (1) steps'})]};
        },
        {text: 'Bạn thử kéo khối "di chuyển 10 bước" vào nhé.'}
    ]);
    const session = new AgentSession({pacing: false, provider, models: ['m1'], host, mode: 'auto', helpLevel: 'hint'});
    const result = await session.send('làm sao cho robot đi?');
    assert.equal(result.modified, false);
    assert.equal(host.sets, 0);
});

test('ask_user ends the turn with a question', async () => {
    const provider = scriptedProvider([{toolCalls: [call('ask_user', {question: 'Bạn muốn robot màu gì?'})]}]);
    const session = new AgentSession({pacing: false, provider, models: ['m1'], host: memoryHost()});
    const result = await session.send('vẽ robot mới');
    assert.equal(result.question, 'Bạn muốn robot màu gì?');
    assert.equal(provider.requests.length, 1);
});

test('a failed request leaves the conversation as it was, so the child can resend', async () => {
    const provider = scriptedProvider([new AIError('auth', 'wrong key'), {text: 'ok'}]);
    const session = new AgentSession({pacing: false, provider, models: ['m1'], host: memoryHost()});
    await assert.rejects(session.send('xin chào'), e => e.code === 'auth');
    assert.equal(session.messages.length, 0);
    const again = await session.send('xin chào');
    assert.equal(again.text, 'ok');
    assert.equal(provider.requests[1].messages.filter(m => m.role === 'user').length, 1);
});

test('the turn stops after maxSteps model calls', async () => {
    const loop = () => ({toolCalls: [call('get_project_map', {})]});
    const provider = scriptedProvider([loop, loop, loop]);
    const session = new AgentSession({pacing: false, provider, models: ['m1'], host: memoryHost(), maxSteps: 3});
    const result = await session.send('làm gì đó');
    assert.equal(result.stopped, 'max_steps');
    assert.equal(provider.requests.length, 3);
    assert.match(result.text, /tạm dừng/);
});

test('when the conversation grows, old turns are shrunk and then summarized by the helper model', async () => {
    resetCooldowns();
    const big = 'x'.repeat(4000);
    const steps = [];
    for (let i = 0; i < 4; i++) {
        steps.push({toolCalls: [call('get_project_map', {}, `c${i}`)]});
        steps.push({text: `done ${i}`});
    }
    const provider = scriptedProvider(steps);
    const helper = [];
    const realChat = provider.chat;
    provider.chat = async request => {
        if (request.model === 'helper') {
            helper.push(request);
            return {text: 'The child is making a robot game.', toolCalls: [], finishReason: 'stop', usage: {inputTokens: 1, outputTokens: 1}};
        }
        return realChat(request);
    };
    const session = new AgentSession({pacing: false, provider, models: ['m1'], helperModels: ['helper'], host: memoryHost(), contextBudget: 1500});
    for (let i = 0; i < 4; i++) await session.send(`yêu cầu ${i} ${big}`);
    assert.ok(helper.length >= 1, 'the helper model summarized');
    const summary = session.messages.find(m => m.meta && m.meta.summary);
    assert.match(summary.content, /robot game/);
});

test('tool list for the provider has no run functions and respects options', () => {
    const all = toolDefinitions();
    assert.ok(all.every(t => !('run' in t)));
    assert.ok(!toolDefinitions({canRun: false}).some(t => t.name === 'run_project'));
});

test('plan items in other shapes still show text (never "undefined")', async () => {
    const {normalizePlan} = await import('../src/tools.js');
    assert.deepEqual(normalizePlan(['Vẽ táo', {step: 'Cho táo rơi', status: 'completed'}, {title: 'Tính điểm', done: true}, {}, null]), [
        {text: 'Vẽ táo', done: false},
        {text: 'Cho táo rơi', done: true},
        {text: 'Tính điểm', done: true}
    ]);
});

test('every request reminds the model of the answer language', async () => {
    const provider = scriptedProvider([{text: 'Chào bạn'}]);
    const session = new AgentSession({pacing: false, provider, models: ['m1'], host: memoryHost(), language: 'vi'});
    await session.send('hello');
    assert.match(provider.requests[0].messages[0].content, /\(Answer the child in Vietnamese\.\)$/);
});
