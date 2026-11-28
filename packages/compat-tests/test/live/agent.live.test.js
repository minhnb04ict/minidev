// The whole assistant with a real model: Gemini writes and tests scripts in MiniDev's default project,
// and the result must be a valid .sb3 that runs in vanilla Scratch. Needs GEMINI_API_KEY (.env):
//   npm run test:live -w @minidev/compat-tests
import test from 'node:test';
import assert from 'node:assert/strict';
import {createProvider, getPreset} from '@minidev/ai-providers';
import {AgentSession, createVmRunner, toSb3} from '@minidev/agent';
import {readScripts, writeScripts, validateProject} from '@minidev/sb3-dsl';
import {VanillaVM, VanillaStorage, robotProjectState, parseSb3} from '../helpers.js';

// Provider under test: MINIDEV_LIVE_PROVIDER=gemini (default) or agnes.
const providerId = process.env.MINIDEV_LIVE_PROVIDER || 'gemini';
const KEYS = {
    gemini: process.env.GEMINI_API_KEY,
    agnes: process.env.AGNES_API_KEY || process.env.Agnes_API_KEY
};
const apiKey = KEYS[providerId];
const skip = apiKey ? false : `no API key for ${providerId}`;
const preset = getPreset(providerId);
const log = (...args) => console.log('   ', ...args);

const memoryHost = state => {
    const host = {
        state,
        getProject: async () => JSON.parse(JSON.stringify(host.state)),
        setProject: async next => {
            host.state = JSON.parse(JSON.stringify(next));
        }
    };
    return host;
};

const run = createVmRunner({VirtualMachine: VanillaVM, Storage: VanillaStorage});

const describeEvent = e => {
    if (e.type === 'tool_start') return `tool ${e.name}${e.args && e.args.sprite ? ` (${e.args.sprite})` : ''}`;
    if (e.type === 'tool_end' && !e.ok) return `  -> failed: ${JSON.stringify(e.result).slice(0, 200)}`;
    if (e.type === 'plan') return `plan: ${e.items.map(i => `${i.done ? '[x]' : '[ ]'} ${i.text}`).join(' | ')}`;
    if (e.type === 'fallback') return `fallback ${e.from} -> ${e.to} (${e.code})`;
    if (e.type === 'retry') return `retry (${e.code})`;
    return null;
};

test(`agent live (${providerId}): two turns of building a game, with a hand edit in between`, {skip, timeout: 600000}, async () => {
    const host = memoryHost(robotProjectState());
    const session = new AgentSession({
        provider: createProvider({preset: providerId, apiKey}),
        models: preset.models.agent,
        helperModels: preset.models.helper,
        reasoning: preset.reasoning,
        host,
        run,
        mode: 'auto',
        onEvent: e => {
            const line = describeEvent(e);
            if (line) log(line);
        }
    });

    // ---- Turn 1 ----
    let started = Date.now();
    const first = await session.send('Khi bấm cờ xanh, cho Robot đi qua lại trên sân khấu, chạm cạnh thì quay lại và đổi trang phục.');
    log(`turn 1: ${first.steps} model calls, ${((Date.now() - started) / 1000).toFixed(1)} s, model ${first.model}`);
    log(`answer: ${first.text.replace(/\n/g, ' ').slice(0, 300)}`);
    assert.equal(first.modified, true, 'the project was changed');
    assert.deepEqual(first.issues, []);
    const robotScripts = readScripts(host.state.json, 'Robot');
    log(`Robot scripts:\n${robotScripts.map(s => s.text).join('\n\n')}`);
    assert.ok(robotScripts.some(s => s.text.startsWith('when flag clicked')));
    const report = await run(host.state, {seconds: 3});
    const robot = report.sprites.find(s => s.name === 'Robot');
    const xs = report.timeline.map(t => t.positions.Robot[0]);
    log(`robot x over time: ${xs.join(', ')} -> ${robot.x}`);
    assert.ok(new Set(xs.concat(robot.x)).size > 1, 'the robot moves');

    // ---- The child edits by hand: a click script ----
    host.state = {...host.state, json: writeScripts(host.state.json, 'Robot', 'when this sprite clicked\nsay [Chào bạn!] for (1) seconds').project};
    const childScript = readScripts(host.state.json, 'Robot').find(s => s.text.startsWith('when this sprite clicked'));

    // ---- Turn 2 ----
    started = Date.now();
    const second = await session.send('Thêm một quả táo rơi từ trên xuống ở chỗ ngẫu nhiên. Robot chạm táo thì được cộng 1 điểm và táo rơi lại từ trên. Bạn có thấy mình vừa thêm gì không?');
    log(`turn 2: ${second.steps} model calls, ${((Date.now() - started) / 1000).toFixed(1)} s, model ${second.model}`);
    log(`answer: ${second.text.replace(/\n/g, ' ').slice(0, 400)}`);
    assert.equal(second.modified, true);
    assert.deepEqual(second.issues, []);

    const sprites = host.state.json.targets.filter(t => !t.isStage).map(t => t.name);
    log(`sprites: ${sprites.join(', ')}`);
    assert.ok(sprites.length >= 2, 'a new sprite (the apple) was created');
    const stillThere = readScripts(host.state.json, 'Robot').find(s => s.id === childScript.id);
    assert.ok(stillThere, 'the child\'s own script is kept');
    assert.equal(stillThere.text, childScript.text);
    const vars = Object.values(host.state.json.targets[0].variables).map(v => v[0]);
    log(`variables: ${vars.join(', ')}`);
    assert.ok(vars.length >= 1, 'a score variable exists');

    // ---- The result is a real Scratch project ----
    assert.deepEqual(validateProject(host.state.json).issues, []);
    await parseSb3(Buffer.from(await toSb3(host.state)));
    const final = await run(host.state, {seconds: 3});
    log(`final run: ${JSON.stringify(final.sprites.map(s => [s.name, s.x, s.y]))} vars ${JSON.stringify(final.variables)}`);

    log(`usage: ${session.usage.calls} calls, ${session.usage.inputTokens} input + ${session.usage.outputTokens} output tokens`);
});
