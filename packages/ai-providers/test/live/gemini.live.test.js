// Calls the real Gemini API. Runs only when GEMINI_API_KEY is set (for example in the repo's .env):
//   npm run test:live -w @minidev/ai-providers
import test from 'node:test';
import assert from 'node:assert/strict';
import {createProvider, getPreset, chatWithFallback} from '../../src/index.js';

const apiKey = process.env.GEMINI_API_KEY;
const preset = getPreset('gemini');
const models = process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : preset.models.agent;
const skip = apiKey ? false : 'GEMINI_API_KEY is not set';
const log = (...args) => console.log('   ', ...args);
const options = {
    onRetry: (e, n, ms) => log(`retry ${n} in ${ms} ms (${e.code})`),
    onFallback: (from, e, to) => log(`${from} failed (${e.code}), trying ${to}`)
};

test(`gemini live: the preset models exist (${models.join(', ')})`, {skip}, async () => {
    const provider = createProvider({preset: 'gemini', apiKey});
    const ids = (await provider.listModels()).map(m => m.id);
    for (const id of [...preset.models.agent, ...preset.models.helper]) assert.ok(ids.includes(id), id);
});

test('gemini live: plain chat', {skip}, async () => {
    const provider = createProvider({preset: 'gemini', apiKey});
    const res = await chatWithFallback(provider, {
        system: 'You answer with one word.',
        reasoning: preset.reasoning,
        messages: [{role: 'user', content: 'Reply with exactly the word OK.'}]
    }, models, options);
    log(`answered by ${res.model}`);
    assert.match(res.text, /OK/i);
    assert.ok(res.usage.inputTokens > 0);
});

test('gemini live: tool call round trip (thought signatures sent back)', {skip}, async () => {
    const provider = createProvider({preset: 'gemini', apiKey});
    const tools = [{
        name: 'add_numbers',
        description: 'Adds two numbers and returns the sum.',
        parameters: {type: 'object', properties: {a: {type: 'number'}, b: {type: 'number'}}, required: ['a', 'b']}
    }];
    const messages = [{role: 'user', content: 'Use the add_numbers tool to add 17 and 25, then tell me the result.'}];
    const first = await chatWithFallback(provider, {messages, tools, reasoning: preset.reasoning}, models, options);
    log(`answered by ${first.model}`);
    assert.equal(first.finishReason, 'tool_calls');
    const call = first.toolCalls.find(c => c.name === 'add_numbers');
    assert.ok(call, 'the model called add_numbers');
    assert.deepEqual([Number(call.args.a), Number(call.args.b)].sort(), [17, 25]);

    messages.push({role: 'assistant', text: first.text, toolCalls: first.toolCalls, providerData: first.providerData});
    messages.push({role: 'tool', results: first.toolCalls.map(c => ({
        toolCallId: c.id, name: c.name, content: {sum: Number(c.args.a) + Number(c.args.b)}
    }))});
    // Same model for the rest of the conversation (its thought signatures are in providerData).
    const second = await chatWithFallback(provider, {messages, tools, reasoning: preset.reasoning}, [first.model], options);
    assert.match(second.text, /42/);
});
