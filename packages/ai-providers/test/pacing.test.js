// A classroom of 35-50 computers on the same AI server: requests must spread out, not arrive together.
import test from 'node:test';
import assert from 'node:assert/strict';
import {AIError, Pacer, backoffDelay, chatWithFallback, resetCooldowns} from '../src/index.js';

// Repeatable "random" numbers.
const seeded = seed => () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
};
const COMPUTERS = 45;

test('a class pressing "Send" together reaches the server spread over ~2 s, not at once', async () => {
    const random = seeded(7);
    const starts = [];
    for (let i = 0; i < COMPUTERS; i++) {
        const pacer = new Pacer();
        let waited = 0;
        await pacer.acquire({now: () => 100000, random, sleep: async ms => {
            waited = ms;
        }});
        starts.push(waited);
    }
    starts.sort((a, b) => a - b);
    assert.ok(starts[starts.length - 1] - starts[0] > 1500, `spread ${starts[0]}..${starts[starts.length - 1]} ms`);
    // No 100 ms window holds more than a quarter of the class.
    for (const t of starts) assert.ok(starts.filter(x => x >= t && x < t + 100).length <= COMPUTERS / 4);
});

test('one computer: requests at least ~1 s apart, at most 2 at a time; a busy server slows it down', async () => {
    let clock = 0;
    const pacer = new Pacer();
    const clockApi = {now: () => clock, random: () => 0.5, sleep: async ms => {
        clock += ms;
    }};
    await pacer.acquire(clockApi);
    const t1 = clock;
    await pacer.acquire(clockApi);
    assert.ok(clock - t1 >= 1000, 'second request waits ~1 s');
    // Two are running: a third waits for one to finish.
    let third = false;
    const waiting = pacer.acquire(clockApi).then(() => {
        third = true;
    });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(third, false);
    pacer.release();
    await waiting;
    assert.equal(third, true);
    pacer.busy();
    pacer.busy();
    assert.equal(pacer.gap, 4000, 'busy answers double the spacing');
    for (let i = 0; i < 20; i++) pacer.ok();
    assert.equal(pacer.gap, 1000, 'successes bring it back to normal');
});

test('backoff waits are random and grow, within their limits', () => {
    const random = seeded(3);
    const first = Array.from({length: 50}, () => backoffDelay(0, {baseMs: 2000, capMs: 30000, random}));
    assert.ok(first.every(d => d >= 1000 && d <= 2000));
    assert.ok(new Set(first).size > 40, 'not the same wait for everybody');
    assert.ok(backoffDelay(10, {baseMs: 2000, capMs: 30000, random}) <= 30000);
    assert.ok(backoffDelay(3, {baseMs: 2000, capMs: 30000, random}) >= 8000);
});

test('after a busy answer the class retries spread over many seconds, and every computer gets its answer', async () => {
    const retryTimes = [];
    const random = seeded(11);
    for (let i = 0; i < COMPUTERS; i++) {
        resetCooldowns();
        let clock = 0;
        const calls = [];
        // The server is overloaded for the first two requests of every computer.
        const provider = {chat: async ({model}) => {
            calls.push(clock);
            if (calls.length <= 2) throw new AIError('server', 'The server is overloaded, please wait', {status: 503});
            return {text: 'ok', toolCalls: [], finishReason: 'stop', usage: {inputTokens: 0, outputTokens: 0}, model};
        }};
        const waits = [];
        const res = await chatWithFallback(provider, {messages: []}, ['agnes-3.0-flash'], {
            now: () => clock, random, sleep: async ms => {
                clock += ms;
            }, onWait: s => waits.push(s)
        });
        assert.equal(res.text, 'ok', 'it waited instead of failing');
        assert.ok(waits.length >= 1, 'the child is told that it is waiting');
        retryTimes.push(calls[2]);
    }
    retryTimes.sort((a, b) => a - b);
    const spread = retryTimes[retryTimes.length - 1] - retryTimes[0];
    assert.ok(spread > 15000, `retries spread over ${spread} ms`);
    for (const t of retryTimes) assert.ok(retryTimes.filter(x => x >= t && x < t + 1000).length <= 6, 'no crowd in any second');
});

test('rate limit with a Retry-After: everybody waits at least that long, plus a different random extra', async () => {
    const random = seeded(5);
    const backAt = [];
    for (let i = 0; i < 20; i++) {
        resetCooldowns();
        let clock = 0;
        let n = 0;
        const provider = {chat: async () => {
            if (n++ === 0) throw new AIError('rate_limit', 'Too many requests', {retryAfter: 20});
            return {text: 'ok', toolCalls: [], finishReason: 'stop', usage: {inputTokens: 0, outputTokens: 0}};
        }};
        await chatWithFallback(provider, {messages: []}, ['m'], {now: () => clock, random, sleep: async ms => {
            clock += ms;
        }});
        backAt.push(clock);
    }
    assert.ok(backAt.every(t => t >= 20000), 'respects the server');
    assert.ok(new Set(backAt.map(t => Math.round(t / 500))).size > 8, 'not all at the same moment');
});
