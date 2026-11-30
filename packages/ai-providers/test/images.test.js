import test from 'node:test';
import assert from 'node:assert/strict';
import {generateImage, createImageService, PRESETS} from '../src/index.js';

const fakeFetch = (...responses) => {
    const calls = [];
    const fn = async (url, init = {}) => {
        calls.push({url, body: init.body ? JSON.parse(init.body) : null});
        const {status = 200, body = {}} = responses.shift();
        return new Response(JSON.stringify(body), {status});
    };
    fn.calls = calls;
    return fn;
};

test('Gemini, Agnes and chat-image answers are read; requests have the right shape', async () => {
    const g = fakeFetch({body: {candidates: [{content: {parts: [{text: 'here'}, {inlineData: {mimeType: 'image/png', data: 'QUJD'}}]}}]}});
    const gi = await generateImage({baseUrl: 'https://g/v1beta', apiKey: 'AIzaFAKE1234567890', fetch: g},
        {model: 'img', api: 'gemini'}, {prompt: 'apple', aspect: '4:3'});
    assert.deepEqual(gi, {mimeType: 'image/png', data: 'QUJD'});
    assert.deepEqual(g.calls[0].body.generationConfig, {responseModalities: ['TEXT', 'IMAGE'], imageConfig: {aspectRatio: '4:3'}});

    const a = fakeFetch({body: {data: [{b64_json: 'WFla'}]}});
    const ai = await generateImage({baseUrl: 'https://a/v1', apiKey: 'sk-fake-abcdefghijkl', fetch: a},
        {model: 'agnes-image-2.5-flash', api: 'agnes'}, {prompt: 'apple'});
    assert.equal(ai.data, 'WFla');
    assert.equal(a.calls[0].url, 'https://a/v1/images/generations');
    assert.deepEqual(a.calls[0].body.extra_body, {response_format: 'b64_json'});
    assert.equal(a.calls[0].body.ratio, '1:1');

    const o = fakeFetch({body: {choices: [{message: {images: [{image_url: {url: 'data:image/png;base64,T0s='}}]}}]}});
    const oi = await generateImage({baseUrl: 'https://o/api/v1', apiKey: 'sk-fake-abcdefghijkl', fetch: o},
        {model: 'm', api: 'chat-image'}, {prompt: 'apple'});
    assert.deepEqual(oi, {mimeType: 'image/png', data: 'T0s='});
    assert.deepEqual(o.calls[0].body.modalities, ['image', 'text']);
});

test('reference pictures are sent to every kind of picture model', async () => {
    const ref = {mimeType: 'image/png', data: 'UkVG'};
    const g = fakeFetch({body: {candidates: [{content: {parts: [{inlineData: {mimeType: 'image/png', data: 'QQ=='}}]}}]}});
    await generateImage({baseUrl: 'https://g', apiKey: 'AIzaFAKE1234567890', fetch: g}, {model: 'm', api: 'gemini'}, {prompt: 'p', images: [ref]});
    assert.deepEqual(g.calls[0].body.contents[0].parts[0], {inlineData: ref});
    const a = fakeFetch({body: {data: [{b64_json: 'QQ=='}]}});
    await generateImage({baseUrl: 'https://a', apiKey: 'sk-fake-abcdefghij', fetch: a}, {model: 'm', api: 'agnes'}, {prompt: 'p', images: [ref]});
    assert.deepEqual(a.calls[0].body.extra_body.image, ['data:image/png;base64,UkVG']);
    const o = fakeFetch({body: {choices: [{message: {images: [{image_url: {url: 'data:image/png;base64,QQ=='}}]}}]}});
    await generateImage({baseUrl: 'https://o', apiKey: 'sk-fake-abcdefghij', fetch: o}, {model: 'm', api: 'chat-image'}, {prompt: 'p', images: [ref]});
    assert.equal(o.calls[0].body.messages[0].content[1].image_url.url, 'data:image/png;base64,UkVG');
});

test('picture service: free models of every provider first, paid only when allowed, busy ones skipped', async () => {
    const seen = [];
    const fetch = async url => {
        seen.push(url);
        if (url.includes('busy')) return new Response(JSON.stringify({error: {message: 'overloaded'}}), {status: 503});
        return new Response(JSON.stringify({data: [{b64_json: 'T0s='}]}), {status: 200});
    };
    const sources = [
        {id: 'paid', baseUrl: 'https://paid', apiKey: 'k1', imageModels: [{model: 'p', api: 'agnes', free: false}]},
        {id: 'busy', baseUrl: 'https://busy', apiKey: 'k2', imageModels: [{model: 'f1', api: 'agnes', free: true}]},
        {id: 'ok', baseUrl: 'https://ok', apiKey: 'k3', imageModels: [{model: 'f2', api: 'agnes', free: true}]}
    ];
    const service = createImageService({pacing: false, sources, fetch});
    assert.deepEqual(service.candidates.map(c => c.model), ['f1', 'f2'], 'paid models are left out by default');
    const picture = await service.generate({prompt: 'apple'});
    assert.equal(picture.model, 'f2');
    assert.deepEqual(seen, ['https://busy/images/generations', 'https://ok/images/generations']);
    seen.length = 0;
    await service.generate({prompt: 'pear'});
    assert.deepEqual(seen, ['https://ok/images/generations'], 'the busy model rests');
    assert.deepEqual(createImageService({pacing: false, sources, fetch, allowPaid: true}).candidates.map(c => c.model), ['f1', 'f2', 'p']);
    await assert.rejects(createImageService({pacing: false, sources: [], fetch}).generate({prompt: 'x'}), e => e.code === 'not_found');
});

test('free models come first in every preset; OpenRouter starts with openrouter/free', () => {
    assert.equal(PRESETS.find(p => p.id === 'openrouter').models.agent[0], 'openrouter/free');
    assert.equal(PRESETS.find(p => p.id === 'agnes').models.agent[0], 'agnes-3.0-flash');
    for (const p of PRESETS) {
        const images = p.imageModels || [];
        const firstPaid = images.findIndex(m => !m.free);
        if (firstPaid >= 0) assert.ok(images.slice(firstPaid).every(m => !m.free), `${p.id}: free picture models first`);
    }
});
