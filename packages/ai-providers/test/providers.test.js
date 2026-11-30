import test from 'node:test';
import assert from 'node:assert/strict';
import {createProvider, AIError, withRetry, redact, PRESETS, chatWithFallback, resetCooldowns, looksLikeApiKey, modelsForAssistant} from '../src/index.js';

const KEY = 'AIzaTEST-not-a-real-key-123456789';

/** A fake fetch that records requests and returns queued responses. */
const fakeFetch = (...responses) => {
    const calls = [];
    const fn = async (url, init = {}) => {
        calls.push({url, init, body: init.body ? JSON.parse(init.body) : null});
        const next = responses.shift();
        if (next instanceof Error) throw next;
        const {status = 200, body = {}, headers = {}} = next;
        return new Response(typeof body === 'string' ? body : JSON.stringify(body), {status, headers});
    };
    fn.calls = calls;
    return fn;
};

const tools = [{
    name: 'add_numbers',
    description: 'Adds two numbers',
    parameters: {type: 'object', properties: {a: {type: 'number'}, b: {type: 'number'}}, required: ['a', 'b']}
}];

const conversation = assistantProviderData => [
    {role: 'user', content: 'add 1 and 2'},
    {role: 'assistant', text: '', toolCalls: [{id: 'c1', name: 'add_numbers', args: {a: 1, b: 2}}], providerData: assistantProviderData},
    {role: 'tool', results: [{toolCallId: 'c1', name: 'add_numbers', content: {sum: 3}}]}
];

test('gemini: request shape, key in a header (never in the URL), tool calls parsed', async () => {
    const fetch = fakeFetch({body: {
        candidates: [{content: {parts: [
            {text: 'thinking...', thought: true},
            {functionCall: {name: 'add_numbers', args: {a: 1, b: 2}}, thoughtSignature: 'sig-1'}
        ]}, finishReason: 'STOP'}],
        usageMetadata: {promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 3}
    }});
    const provider = createProvider({preset: 'gemini', apiKey: KEY, fetch});
    const res = await provider.chat({model: 'gemini-flash-latest', system: 'be nice', messages: [{role: 'user', content: 'hi'}], tools});
    const [call] = fetch.calls;
    assert.equal(call.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent');
    assert.ok(!call.url.includes(KEY));
    assert.equal(call.init.headers['x-goog-api-key'], KEY);
    assert.deepEqual(call.body.systemInstruction, {parts: [{text: 'be nice'}]});
    assert.equal(call.body.tools[0].functionDeclarations[0].name, 'add_numbers');
    assert.equal(res.text, '', 'thought text is not returned');
    assert.deepEqual(res.toolCalls, [{id: 'call_1', name: 'add_numbers', args: {a: 1, b: 2}}]);
    assert.equal(res.finishReason, 'tool_calls');
    assert.deepEqual(res.usage, {inputTokens: 10, outputTokens: 8});
});

test('gemini: the model\'s own parts (thought signatures) are sent back unchanged', async () => {
    const fetch = fakeFetch({body: {candidates: [{content: {parts: [{text: '3'}]}, finishReason: 'STOP'}]}});
    const provider = createProvider({preset: 'gemini', apiKey: KEY, fetch});
    const parts = [{functionCall: {name: 'add_numbers', args: {a: 1, b: 2}}, thoughtSignature: 'sig-1'}];
    const res = await provider.chat({model: 'm', messages: conversation({gemini: {parts}})});
    const contents = fetch.calls[0].body.contents;
    assert.deepEqual(contents[1], {role: 'model', parts});
    assert.deepEqual(contents[2], {role: 'user', parts: [{functionResponse: {name: 'add_numbers', response: {sum: 3}}}]});
    assert.equal(res.text, '3');
});

test('gemini: a blocked prompt becomes a "blocked" error', async () => {
    const fetch = fakeFetch({body: {promptFeedback: {blockReason: 'SAFETY'}}});
    const provider = createProvider({preset: 'gemini', apiKey: KEY, fetch});
    await assert.rejects(provider.chat({model: 'm', messages: [{role: 'user', content: 'x'}]}), e => e.code === 'blocked');
});

test('openai-compatible (Agnes preset): request shape and tool calls', async () => {
    const fetch = fakeFetch({body: {
        choices: [{message: {content: null, tool_calls: [
            {id: 't1', type: 'function', function: {name: 'add_numbers', arguments: '{"a":1,"b":2}'}},
            {id: 't2', type: 'function', function: {name: 'add_numbers', arguments: '{broken'}}
        ]}, finish_reason: 'tool_calls'}],
        usage: {prompt_tokens: 7, completion_tokens: 2}
    }});
    const provider = createProvider({preset: 'agnes', apiKey: 'sk-test-key-abcdefghijkl', fetch});
    const res = await provider.chat({model: 'agnes-3.0-pro', system: 'sys', messages: conversation(), tools});
    const [call] = fetch.calls;
    assert.equal(call.url, 'https://apihub.agnes-ai.com/v1/chat/completions');
    assert.equal(call.init.headers.authorization, 'Bearer sk-test-key-abcdefghijkl');
    assert.deepEqual(call.body.messages.map(m => m.role), ['system', 'user', 'assistant', 'tool']);
    assert.equal(call.body.messages[2].tool_calls[0].function.arguments, '{"a":1,"b":2}');
    assert.equal(call.body.messages[3].tool_call_id, 'c1');
    assert.equal(call.body.tools[0].type, 'function');
    assert.deepEqual(res.toolCalls[0], {id: 't1', name: 'add_numbers', args: {a: 1, b: 2}});
    assert.deepEqual(res.toolCalls[1].args, {__invalidJson: '{broken'});
    assert.deepEqual(res.usage, {inputTokens: 7, outputTokens: 2});
});

test('a keyless OpenAI-compatible server works without a key; custom needs a base URL', async () => {
    const fetch = fakeFetch({body: {choices: [{message: {content: 'hi'}, finish_reason: 'stop'}]}});
    const provider = createProvider({type: 'openai-compatible', baseUrl: 'http://localhost:8080/v1', fetch});
    const res = await provider.chat({model: 'llama', messages: [{role: 'user', content: 'hi'}]});
    assert.equal(res.text, 'hi');
    assert.equal(fetch.calls[0].init.headers.authorization, undefined);
    assert.throws(() => createProvider({preset: 'custom', apiKey: 'x'}), /base URL/);
    assert.throws(() => createProvider({preset: 'gemini'}), e => e.code === 'auth');
});

test('anthropic: request shape, browser header, tool use parsed', async () => {
    const fetch = fakeFetch({body: {
        content: [{type: 'text', text: 'ok'}, {type: 'tool_use', id: 'tu1', name: 'add_numbers', input: {a: 1, b: 2}}],
        stop_reason: 'tool_use', usage: {input_tokens: 3, output_tokens: 4}
    }});
    const provider = createProvider({preset: 'anthropic', apiKey: 'sk-ant-test-abcdefghijkl', fetch, browser: true});
    const res = await provider.chat({model: 'claude-sonnet-5-5', system: 's', messages: conversation(), tools});
    const [call] = fetch.calls;
    assert.equal(call.url, 'https://api.anthropic.com/v1/messages');
    assert.equal(call.init.headers['anthropic-dangerous-direct-browser-access'], 'true');
    assert.equal(call.body.system, 's');
    assert.equal(call.body.tools[0].input_schema.type, 'object');
    assert.equal(call.body.messages[2].content[0].type, 'tool_result');
    assert.equal(res.text, 'ok');
    assert.deepEqual(res.toolCalls, [{id: 'tu1', name: 'add_numbers', args: {a: 1, b: 2}}]);
});

test('HTTP errors map to codes, keep the retry delay, and never contain the key', async () => {
    const cases = [
        [{status: 401, body: {error: {message: `bad key ${KEY}`}}}, 'auth'],
        [{status: 429, body: {error: {message: 'slow down', details: [{retryDelay: '17s'}]}}}, 'rate_limit'],
        [{status: 429, body: {error: {message: 'You exceeded your current quota, check billing'}}}, 'quota'],
        [{status: 500, body: 'oops'}, 'server'],
        [{status: 400, body: {error: {message: 'bad schema'}}}, 'bad_request']
    ];
    for (const [response, code] of cases) {
        const provider = createProvider({preset: 'gemini', apiKey: KEY, fetch: fakeFetch(response)});
        await assert.rejects(provider.chat({model: 'm', messages: [{role: 'user', content: 'x'}]}), e => {
            assert.ok(e instanceof AIError);
            assert.equal(e.code, code);
            assert.ok(!e.message.includes(KEY), 'key redacted');
            if (code === 'rate_limit') assert.equal(e.retryAfter, 17);
            return true;
        });
    }
    const offline = createProvider({preset: 'gemini', apiKey: KEY, fetch: fakeFetch(new TypeError('fetch failed'))});
    await assert.rejects(offline.chat({model: 'm', messages: []}), e => e.code === 'network');
});

test('withRetry retries rate limits but not auth errors', async () => {
    let attempts = 0;
    const result = await withRetry(async () => {
        attempts++;
        if (attempts < 3) throw new AIError('rate_limit', 'slow', {retryAfter: 0});
        return 'done';
    }, {baseDelayMs: 1});
    assert.equal(result, 'done');
    assert.equal(attempts, 3);
    let authAttempts = 0;
    await assert.rejects(withRetry(async () => {
        authAttempts++;
        throw new AIError('auth', 'no');
    }, {baseDelayMs: 1}));
    assert.equal(authAttempts, 1);
});

test('redact hides keys that look like API keys', () => {
    assert.equal(redact('key sk-abcdefghijklmnop end'), 'key [key] end');
    assert.equal(redact('x AIzaSyA1234567890abcdefghij y'), 'x [key] y');
});

test('every preset has the fields the settings screen needs', () => {
    for (const p of PRESETS) {
        assert.ok(p.id && p.name && p.type && p.models && p.capabilities, p.id);
        assert.ok(['gemini', 'openai-compatible', 'anthropic'].includes(p.type), p.id);
    }
});

test('gemini: reasoning sets thinkingLevel; openai-compatible sets reasoning_effort', async () => {
    const g = fakeFetch({body: {candidates: [{content: {parts: [{text: 'ok'}]}, finishReason: 'STOP'}]}});
    await createProvider({preset: 'gemini', apiKey: KEY, fetch: g}).chat({model: 'm', reasoning: 'low', messages: [{role: 'user', content: 'x'}]});
    assert.deepEqual(g.calls[0].body.generationConfig.thinkingConfig, {thinkingLevel: 'low'});
    const o = fakeFetch({body: {choices: [{message: {content: 'ok'}, finish_reason: 'stop'}]}});
    await createProvider({preset: 'agnes', apiKey: 'sk-x-abcdefghijklmn', fetch: o}).chat({model: 'm', reasoning: 'low', messages: [{role: 'user', content: 'x'}]});
    assert.equal(o.calls[0].body.reasoning_effort, 'low');
});

test('a request that takes too long fails with "timeout" instead of hanging', async () => {
    const slowFetch = (url, init) => new Promise((resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(init.signal.reason), {once: true});
    });
    const provider = createProvider({preset: 'gemini', apiKey: KEY, fetch: slowFetch});
    // AbortSignal.timeout does not keep Node running by itself (a real socket would); keep the test alive.
    const keepAlive = setTimeout(() => {}, 5000);
    try {
        await assert.rejects(provider.chat({model: 'm', timeoutMs: 50, messages: [{role: 'user', content: 'x'}]}), e => e.code === 'timeout');
    } finally {
        clearTimeout(keepAlive);
    }
});

test('chatWithFallback moves to the next model when one is busy, and says which model answered', async () => {
    resetCooldowns();
    const fetch = fakeFetch(
        {status: 503, body: {error: {message: 'high demand'}}},
        {status: 503, body: {error: {message: 'high demand'}}},
        {body: {candidates: [{content: {parts: [{text: 'hi'}]}, finishReason: 'STOP'}]}}
    );
    const provider = createProvider({preset: 'gemini', apiKey: KEY, fetch});
    const switched = [];
    const res = await chatWithFallback(provider, {messages: [{role: 'user', content: 'x'}]}, ['busy-model', 'ok-model'], {pacing: false, sleep: async () => {}, 
        retriesPerModel: 1, onFallback: (from, e, to) => switched.push([from, e.code, to])
    });
    assert.equal(res.model, 'ok-model');
    assert.equal(res.text, 'hi');
    assert.deepEqual(switched, [['busy-model', 'server', 'ok-model']]);
    assert.ok(fetch.calls[0].url.includes('busy-model') && fetch.calls[2].url.includes('ok-model'));
});

test('chatWithFallback does not hide a wrong key behind other models', async () => {
    resetCooldowns();
    const fetch = fakeFetch({status: 401, body: {error: {message: 'bad key'}}});
    const provider = createProvider({preset: 'gemini', apiKey: KEY, fetch});
    await assert.rejects(chatWithFallback(provider, {messages: []}, ['a', 'b'], {pacing: false}), e => e.code === 'auth');
    assert.equal(fetch.calls.length, 1);
});

test('chatWithFallback skips a busy model on the next request (cooldown) and never retries a timeout', async () => {
    resetCooldowns();
    let clock = 0;
    const now = () => clock;
    const seen = [];
    const provider = {
        chat: async ({model}) => {
            seen.push(model);
            if (model === 'slow') throw new AIError('timeout', 'too slow');
            return {text: 'ok', toolCalls: [], finishReason: 'stop', usage: {inputTokens: 0, outputTokens: 0}};
        }
    };
    const first = await chatWithFallback(provider, {messages: []}, ['slow', 'fast'], {pacing: false, now, retriesPerModel: 2});
    assert.equal(first.model, 'fast');
    assert.deepEqual(seen, ['slow', 'fast'], 'the timeout was not retried');
    seen.length = 0;
    await chatWithFallback(provider, {messages: []}, ['slow', 'fast'], {pacing: false, now});
    assert.deepEqual(seen, ['fast'], 'the slow model is skipped while cooling down');
    clock += 11 * 60 * 1000;
    seen.length = 0;
    await chatWithFallback(provider, {messages: []}, ['slow', 'fast'], {pacing: false, now});
    assert.deepEqual(seen, ['slow', 'fast'], 'tried again after the cooldown');
});

test('rate limits: switch model first, then wait for the retry time instead of failing, and learn the per-minute limit', async () => {
    resetCooldowns();
    let clock = 0;
    const waits = [];
    const seen = [];
    const limited = model => new AIError('rate_limit', `Quota exceeded for metric requests per minute, limit: 2, model: ${model}`, {retryAfter: 30});
    let aCalls = 0;
    const aTimes = [];
    const provider = {
        chat: async ({model}) => {
            seen.push(model);
            if (model === 'a') aTimes.push(clock);
            if (model === 'a' && aCalls++ === 0) throw limited('a');
            if (model === 'b') throw limited('b');
            return {text: 'ok', toolCalls: [], finishReason: 'stop', usage: {inputTokens: 0, outputTokens: 0}};
        }
    };
    const options = {
        random: () => 0,
        now: () => clock,
        sleep: async ms => {
            clock += ms;
        },
        onWait: seconds => waits.push(seconds)
    };
    const res = await chatWithFallback(provider, {messages: []}, ['a', 'b'], options);
    assert.equal(res.model, 'a');
    assert.deepEqual(seen, ['a', 'b', 'a'], 'a limited -> b limited -> wait -> a');
    assert.equal(waits.length, 1);
    assert.ok(waits[0] >= 25 && waits[0] <= 30, `waited ${waits[0]} s (the retry time, less the pacing already spent)`);

    // "limit: 2" was learned (the refused request counts too): more requests are spaced out so that
    // no 60-second window holds more than 2 requests to "a".
    for (let i = 0; i < 3; i++) await chatWithFallback(provider, {messages: []}, ['a'], options);
    for (const t of aTimes) {
        assert.ok(aTimes.filter(x => x >= t && x < t + 60000).length <= 2, `too many requests after ${t} ms: ${aTimes}`);
    }
    assert.ok(waits.length >= 3, 'it waited instead of hitting the limit');
});

test('a daily free-tier limit is reported as "quota" (waiting a minute will not help)', async () => {
    const fetch = fakeFetch({status: 429, body: {error: {message: 'Quota exceeded for metric generate_content_free_tier_requests per day, limit: 20', details: [{retryDelay: '40s'}]}}});
    const provider = createProvider({preset: 'gemini', apiKey: KEY, fetch});
    await assert.rejects(provider.chat({model: 'm', messages: []}), e => e.code === 'quota');
});

test('when every model is out of daily quota, the error says "quota" (not a vague failure)', async () => {
    resetCooldowns();
    const provider = {chat: async () => {
        throw new AIError('quota', 'per day limit', {retryAfter: 3600});
    }};
    await assert.rejects(chatWithFallback(provider, {messages: []}, ['a', 'b'], {pacing: false}), e => e.code === 'quota');
    // The next request does not even call the provider, and still explains why.
    await assert.rejects(chatWithFallback(provider, {messages: []}, ['a', 'b'], {pacing: false}), e => e.code === 'quota' && /quota/.test(e.message));
});

test('a 403 "insufficient quota" (Agnes with no balance) is a quota error, not a wrong key', async () => {
    const fetch = fakeFetch({status: 403, body: {error: {message: 'Insufficient user quota, remaining: $0.000000'}}});
    const provider = createProvider({preset: 'agnes', apiKey: 'sk-test-abcdefghijklmn', fetch});
    await assert.rejects(provider.chat({model: 'agnes-3.0-pro', messages: []}), e => e.code === 'quota');
});

test('"model not available for your group" moves on to the next model and names the failed model', async () => {
    resetCooldowns();
    const fetch = fakeFetch(
        {status: 403, body: {error: {message: 'Model agnes-3.0-pro is not available for your current group.'}}},
        {body: {choices: [{message: {content: 'OK'}, finish_reason: 'stop'}]}}
    );
    const provider = createProvider({preset: 'agnes', apiKey: 'sk-test-abcdefghijklmn', fetch});
    const res = await chatWithFallback(provider, {messages: []}, ['agnes-3.0-pro', 'agnes-3.0-flash'], {pacing: false});
    assert.equal(res.model, 'agnes-3.0-flash');
    resetCooldowns();
    const only = createProvider({preset: 'agnes', apiKey: 'sk-test-abcdefghijklmn', fetch: fakeFetch(
        {status: 403, body: {error: {message: 'Model x is not available for your current group.'}}}
    )});
    await assert.rejects(chatWithFallback(only, {messages: []}, ['x'], {pacing: false}), e => e.code === 'not_found' && e.model === 'x');
});

test('looksLikeApiKey catches keys typed into the model box', () => {
    assert.equal(looksLikeApiKey('sk-FAKEfakeFAKEfakeFAKEfake0123456789'), true);
    assert.equal(looksLikeApiKey('AIzaFAKEfake1234567890abcd'), true);
    assert.equal(looksLikeApiKey('my-secret', 'my-secret'), true);
    for (const model of ['agnes-3.0-flash', 'gemini-3.5-flash', 'claude-sonnet-5-5', 'meta-llama/llama-3.3-70b-instruct:free', '']) {
        assert.equal(looksLikeApiKey(model), false, model);
    }
});

test('there is no local-model (Ollama) preset: local models are not suitable for students', () => {
    assert.ok(!PRESETS.some(p => p.id === 'ollama' || p.desktopOnly));
});

test('Gemini 400 "API key not valid" is a key problem (auth)', async () => {
    const fetch = fakeFetch({status: 400, body: {error: {message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT'}}});
    const provider = createProvider({preset: 'gemini', apiKey: KEY, fetch});
    await assert.rejects(provider.chat({model: 'm', messages: []}), e => e.code === 'auth');
});

test('model lists: tool-capable models only, free ones first (OpenRouter style data)', async () => {
    const fetch = fakeFetch({body: {data: [
        {id: 'b/paid', supported_parameters: ['tools'], pricing: {prompt: '0.1', completion: '0.2'}},
        {id: 'a/no-tools', supported_parameters: ['temperature']},
        {id: 'c/free-model:free', supported_parameters: ['tools', 'temperature']},
        {id: 'd/text-embedding-3'}
    ]}});
    const provider = createProvider({preset: 'openrouter', apiKey: 'sk-or-test-abcdefghijk', fetch});
    const models = modelsForAssistant(await provider.listModels());
    assert.deepEqual(models.map(m => m.id), ['c/free-model:free', 'b/paid']);
    assert.equal(models[0].free, true);
});
