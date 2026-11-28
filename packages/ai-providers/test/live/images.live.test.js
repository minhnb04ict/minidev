// Draws one real picture with the free picture models (Agnes). Runs only with AGNES_API_KEY / Agnes_API_KEY.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createImageService, getPreset} from '../../src/index.js';

const apiKey = process.env.AGNES_API_KEY || process.env.Agnes_API_KEY;
const skip = apiKey ? false : 'AGNES_API_KEY is not set';

test('pictures live: a free picture model draws a sprite picture', {skip, timeout: 300000}, async () => {
    const agnes = getPreset('agnes');
    const service = createImageService({sources: [{id: 'agnes', baseUrl: agnes.baseUrl, apiKey, imageModels: agnes.imageModels}]});
    const started = Date.now();
    const picture = await service.generate({
        prompt: 'A cute green baby dragon, flat cartoon, plain white background, no text',
        onFallback: (from, e, to) => console.log(`    ${from} failed (${e.code}), trying ${to}`)
    });
    console.log(`    drawn by ${picture.model} in ${Math.round((Date.now() - started) / 1000)} s, ${Math.round(picture.data.length * 0.75 / 1024)} KB`);
    assert.match(picture.mimeType, /^image\//);
    const bytes = Buffer.from(picture.data, 'base64');
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
    const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8;
    assert.ok(isPng || isJpg, 'a PNG or JPG picture');
});
