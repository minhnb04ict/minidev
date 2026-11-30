import test from 'node:test';
import assert from 'node:assert/strict';
import {
    AgentSession, removeBackground, visibleBounds, borderColor, fitInside, coverCrop, pictureStyle
} from '../src/index.js';

const ROBOT_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" fill="#7c5cff"/></svg>';

const baseState = () => ({
    json: {
        targets: [
            {isStage: true, name: 'Stage', variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {},
                currentCostume: 0, costumes: [{name: 'backdrop1', dataFormat: 'svg', assetId: 'a', md5ext: 'a.svg'}],
                sounds: [], volume: 100, layerOrder: 0}
        ],
        monitors: [], extensions: [], meta: {semver: '3.0.0'}
    },
    assets: {'a.svg': '<svg/>'}
});

const memoryHost = () => {
    const host = {
        state: baseState(),
        getProject: async () => ({json: JSON.parse(JSON.stringify(host.state.json)), assets: {...host.state.assets}}),
        setProject: async next => {
            host.state = next;
        }
    };
    return host;
};

const scriptedProvider = steps => ({
    chat: async request => {
        const step = steps.shift();
        const res = typeof step === 'function' ? step(request) : step;
        return {text: '', toolCalls: [], finishReason: 'stop', usage: {inputTokens: 1, outputTokens: 1}, ...res};
    }
});

/** White background with a red square in the middle and one white "eye" pixel inside it. */
const syntheticPicture = (width = 20, height = 20) => {
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    for (let y = 5; y < 15; y++) {
        for (let x = 6; x < 14; x++) {
            const i = ((y * width) + x) * 4;
            data[i] = 200;
            data[i + 1] = 40;
            data[i + 2] = 40;
        }
    }
    const eye = ((8 * width) + 9) * 4;
    data[eye] = 255;
    data[eye + 1] = 255;
    data[eye + 2] = 255;
    return {width, height, data};
};

test('background removed from the border inward; white inside the character kept; bounds trimmed', () => {
    const img = syntheticPicture();
    assert.deepEqual(borderColor(img).map(Math.round), [255, 255, 255]);
    const {removed} = removeBackground(img);
    assert.ok(removed > 0.7 && removed < 0.85, `removed ${removed}`);
    assert.equal(img.data[3], 0, 'corner is transparent');
    assert.equal(img.data[(((8 * 20) + 9) * 4) + 3], 255, 'the white eye inside stays');
    assert.deepEqual(visibleBounds(img, {margin: 0}), {x: 6, y: 5, width: 8, height: 10});
});

test('sizes and styles', () => {
    assert.deepEqual(fitInside(800, 400, 240), {width: 240, height: 120});
    assert.deepEqual(fitInside(100, 50, 240), {width: 100, height: 50});
    assert.deepEqual(coverCrop(1000, 1000, 4, 3), {x: 0, y: 125, width: 1000, height: 750});
    assert.deepEqual(coverCrop(1600, 900, 4, 3), {x: 200, y: 0, width: 1200, height: 900});
    assert.match(pictureStyle('a red apple', 'sprite'), /^a red apple\. .*white background/);
    assert.match(pictureStyle('a park', 'backdrop'), /no characters/);
});

test('drawing tools use the picture model when there is one, SVG otherwise or as a backup', async () => {
    const host = memoryHost();
    const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]);
    const asked = [];
    const call = (name, args, id) => ({id, name, args});
    const provider = scriptedProvider([
        req => {
            assert.ok(req.tools.find(t => t.name === 'create_sprite').parameters.properties.picture, 'picture option offered');
            assert.match(req.system, /use "picture"/);
            return {toolCalls: [
                call('create_sprite', {name: 'Mèo', picture: 'an orange cat astronaut'}, 'a'),
                call('add_costume', {sprite: 'Stage', name: 'vũ trụ', picture: 'outer space with planets', make_current: true}, 'b'),
                call('add_costume', {sprite: 'Mèo', name: 'mèo-2', picture: 'FAIL', svg: ROBOT_SVG}, 'c')
            ]};
        },
        {text: 'xong'}
    ]);
    const makePicture = async (description, kind) => {
        asked.push([description, kind]);
        if (description === 'FAIL') throw new Error('model busy');
        return {bytes: png, format: kind === 'backdrop' ? 'jpg' : 'png', width: 240, height: 200};
    };
    const session = new AgentSession({pacing: false, provider, models: ['m1'], host, mode: 'auto', makePicture});
    await session.send('vẽ mèo');
    assert.deepEqual(asked, [
        ['an orange cat astronaut', 'sprite'], ['outer space with planets', 'backdrop'], ['FAIL', 'sprite']
    ]);
    const cat = host.state.json.targets.find(t => t.name === 'Mèo');
    assert.deepEqual(cat.costumes.map(c => [c.dataFormat, c.bitmapResolution, c.rotationCenterX]),
        [['png', 2, 120], ['svg', undefined, 20]]);
    const stage = host.state.json.targets[0];
    assert.equal(stage.costumes.find(c => c.name === 'vũ trụ').dataFormat, 'jpg');
    assert.equal(stage.costumes[stage.currentCostume].name, 'vũ trụ', 'the new backdrop shows right away');
    assert.ok(host.state.assets[cat.costumes[0].md5ext] instanceof Uint8Array);
});

test('a turn that only adds a backdrop is a change, and it is applied', async () => {
    const host = memoryHost();
    const provider = scriptedProvider([
        {toolCalls: [{id: 'x', name: 'add_costume', args: {sprite: 'Stage', name: 'rừng', picture: 'a forest', make_current: true}}]},
        {text: 'xong'}
    ]);
    const makePicture = async () => ({bytes: new Uint8Array([1, 2, 3]), format: 'jpg', width: 960, height: 720});
    const result = await new AgentSession({pacing: false, provider, models: ['m1'], host, mode: 'auto', makePicture}).send('đổi phông');
    assert.equal(result.modified, true);
    assert.deepEqual(result.changes.costumes.map(c => c.change), ['added', 'shown']);
    assert.equal(host.state.json.targets[0].costumes[host.state.json.targets[0].currentCostume].name, 'rừng');
});

test('pictures asked in one response are drawn at the same time; new costumes match the current one', async () => {
    const host = memoryHost();
    const started = [];
    const makePicture = async (description, kind, {reference} = {}) => {
        started.push({description, at: Date.now(), reference});
        await new Promise(resolve => setTimeout(resolve, 150));
        return {bytes: new Uint8Array([7, 7, 7]), format: kind === 'backdrop' ? 'jpg' : 'png', width: 200, height: 200};
    };
    const provider = scriptedProvider([
        {toolCalls: [
            {id: 'a', name: 'create_sprite', args: {name: 'Mèo', svg: ROBOT_SVG}},
            {id: 'b', name: 'add_costume', args: {sprite: 'Stage', name: 'rừng', picture: 'a forest'}},
            {id: 'c', name: 'add_costume', args: {sprite: 'Mèo', name: 'nhảy', picture: 'the cat jumping'}}
        ]},
        {text: 'xong'}
    ]);
    const t0 = Date.now();
    await new AgentSession({pacing: false, provider, models: ['m1'], host, mode: 'auto', makePicture}).send('vẽ');
    const took = Date.now() - t0;
    assert.equal(started.length, 2);
    assert.ok(took < 290, `two 150 ms pictures took ${took} ms: they were drawn one after the other`);
    // "Mèo" did not exist when the response arrived, so its new costume could not be matched then;
    // a costume for a sprite that already exists gets its current costume as reference.
    const host2 = memoryHost();
    host2.state = {json: JSON.parse(JSON.stringify(host.state.json)), assets: {...host.state.assets}};
    started.length = 0;
    const provider2 = scriptedProvider([
        {toolCalls: [{id: 'd', name: 'add_costume', args: {sprite: 'Mèo', name: 'chạy', picture: 'the cat running'}}]},
        {text: 'xong'}
    ]);
    await new AgentSession({pacing: false, provider: provider2, models: ['m1'], host: host2, mode: 'auto', makePicture}).send('thêm');
    assert.equal(started[0].reference.format, 'svg');
    assert.match(started[0].reference.data, /<svg/);
});

test('sprite sheet rules: frames are named by action/direction, kept together, and keep the pivot', async () => {
    const host = memoryHost();
    const makePicture = async (description, kind, {reference, role} = {}) => ({
        bytes: new Uint8Array([description.length, 1, 2]), format: 'png', width: 256, height: 256,
        rotationCenterX: 128, rotationCenterY: role === 'effect' ? 128 : 256, ref: reference
    });
    const call = (id, name, args) => ({id, name, args});
    const provider = scriptedProvider([
        {toolCalls: [call('a', 'create_sprite', {name: 'Mèo', picture: 'a cat', action: 'idle'})]},
        {toolCalls: [call('b', 'add_costume', {sprite: 'Mèo', picture: 'the cat running', action: 'run'})]},
        {toolCalls: [call('c', 'add_costume', {sprite: 'Mèo', picture: 'the cat idle, blinking', action: 'idle'})]},
        {toolCalls: [call('d', 'add_costume', {sprite: 'Mèo', picture: 'the cat running, step 2', action: 'run'})]},
        {text: 'xong'}
    ]);
    await new AgentSession({pacing: false, provider, models: ['m1'], host, mode: 'auto', makePicture}).send('làm mèo chạy');
    const cat = host.state.json.targets.find(t => t.name === 'Mèo');
    assert.deepEqual(cat.costumes.map(c => c.name), [
        'char_meo_idle_E_01', 'char_meo_idle_E_02', 'char_meo_run_E_01', 'char_meo_run_E_02'
    ], 'frames of an action stay together, in order');
    assert.ok(cat.costumes.every(c => c.rotationCenterX === 128 && c.rotationCenterY === 256), 'same pivot (bottom-centre)');
});

test('without a picture model, the picture option is not offered', async () => {
    let tools;
    const provider = scriptedProvider([req => {
        tools = req.tools;
        return {text: 'ok'};
    }]);
    await new AgentSession({pacing: false, provider, models: ['m1'], host: memoryHost()}).send('hi');
    assert.ok(!tools.find(t => t.name === 'create_sprite').parameters.properties.picture);
});
