// Calls the real Agnes AI API. Runs only when AGNES_API_KEY (or Agnes_API_KEY) is set, e.g. in .env.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createProvider, getPreset, chatWithFallback} from '../../src/index.js';

const apiKey = process.env.AGNES_API_KEY || process.env.Agnes_API_KEY;
const preset = getPreset('agnes');
const models = process.env.AGNES_MODEL ? [process.env.AGNES_MODEL] : preset.models.agent;
const skip = apiKey ? false : 'AGNES_API_KEY is not set';
const log = (...args) => console.log('   ', ...args);
const options = {onFallback: (from, e, to) => log(`${from} failed (${e.code}), trying ${to}`)};

test(`agnes live: plain chat (${models.join(', ')})`, {skip}, async () => {
    const provider = createProvider({preset: 'agnes', apiKey});
    const res = await chatWithFallback(provider, {
        system: 'You answer with one word.',
        messages: [{role: 'user', content: 'Reply with exactly the word OK.'}]
    }, models, options);
    log(`answered by ${res.model}`);
    assert.match(res.text, /OK/i);
});

test('agnes live: tool call round trip', {skip}, async () => {
    const provider = createProvider({preset: 'agnes', apiKey});
    const tools = [{
        name: 'add_numbers',
        description: 'Adds two numbers and returns the sum.',
        parameters: {type: 'object', properties: {a: {type: 'number'}, b: {type: 'number'}}, required: ['a', 'b']}
    }];
    const messages = [{role: 'user', content: 'Use the add_numbers tool to add 17 and 25, then tell me the result.'}];
    const first = await chatWithFallback(provider, {messages, tools}, models, options);
    log(`answered by ${first.model}; tool calls: ${JSON.stringify(first.toolCalls)}`);
    assert.equal(first.finishReason, 'tool_calls');
    const call = first.toolCalls.find(c => c.name === 'add_numbers');
    assert.ok(call);
    assert.deepEqual([Number(call.args.a), Number(call.args.b)].sort(), [17, 25]);
    messages.push({role: 'assistant', text: first.text, toolCalls: first.toolCalls, providerData: first.providerData});
    messages.push({role: 'tool', results: first.toolCalls.map(c => ({
        toolCallId: c.id, name: c.name, content: {sum: Number(c.args.a) + Number(c.args.b)}
    }))});
    const second = await chatWithFallback(provider, {messages, tools}, [first.model], options);
    assert.match(second.text, /42/);
});
