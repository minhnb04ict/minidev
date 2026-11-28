// Picture costumes made by the assistant (PNG sprites, JPG backdrops) must be valid Scratch 3 costumes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {createSprite, addPictureCostume, toSb3} from '@minidev/agent';
import {createVanillaVM, parseSb3, defaultProjectState} from './helpers.js';

const crcTable = Array.from({length: 256}, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});
const crc32 = bytes => {
    let c = 0xffffffff;
    for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'ascii');
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
};
/** A real RGBA PNG of the given size (a red disc on transparent). */
const makePng = (width, height) => {
    const raw = Buffer.alloc((width * 4 + 1) * height);
    for (let y = 0; y < height; y++) {
        raw[y * ((width * 4) + 1)] = 0;
        for (let x = 0; x < width; x++) {
            const i = (y * ((width * 4) + 1)) + 1 + (x * 4);
            const inside = ((x - (width / 2)) ** 2) + ((y - (height / 2)) ** 2) < (Math.min(width, height) / 2.2) ** 2;
            raw[i] = 230;
            raw[i + 1] = 60;
            raw[i + 2] = 60;
            raw[i + 3] = inside ? 255 : 0;
        }
    }
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header[8] = 8;
    header[9] = 6;
    return new Uint8Array(Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))
    ]));
};

test('a sprite drawn by a picture model (PNG, double resolution) opens in vanilla Scratch', async () => {
    const png = makePng(240, 200);
    let state = createSprite(defaultProjectState(), {name: 'Táo', picture: {bytes: png, format: 'png', width: 240, height: 200}, x: 50});
    state = addPictureCostume(state, 'Táo', 'táo-2', {bytes: makePng(200, 240), format: 'png', width: 200, height: 240});
    const sb3 = Buffer.from(await toSb3(state));
    await parseSb3(sb3);
    const vm = createVanillaVM();
    await vm.loadProject(sb3);
    const apple = vm.runtime.getSpriteTargetByName('Táo');
    assert.ok(apple, 'the sprite loaded');
    const costumes = apple.getCostumes();
    assert.deepEqual(costumes.map(c => [c.name, c.dataFormat, c.bitmapResolution]), [['Táo', 'png', 2], ['táo-2', 'png', 2]]);
    assert.equal(costumes[0].rotationCenterX, 120);
    assert.equal(costumes[0].rotationCenterY, 100);
    assert.equal(apple.x, 50);
});
