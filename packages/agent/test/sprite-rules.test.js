import test from 'node:test';
import assert from 'node:assert/strict';
import {
    SPRITE_RULES, snakeCase, framePrefix, parseFrameName, nextFrame, placeInCell, pivotPixels, cleanAlpha,
    checkFrames, isPowerOfTwo, normalizeDirection
} from '../src/sprite-rules.js';

test('names follow {category}_{entity}_{action}_{direction}_{frame} in snake_case', () => {
    assert.equal(snakeCase('Rồng con'), 'rong_con');
    assert.equal(snakeCase('TeRa'), 'tera');
    assert.equal(snakeCase('Đi bộ!'), 'di_bo');
    assert.equal(framePrefix({entity: 'Knight', action: 'run', direction: 'se'}), 'char_knight_run_SE');
    assert.equal(framePrefix({role: 'effect', entity: 'Spark', action: 'burst'}), 'fx_spark_burst_E', 'side view faces East by default');
    assert.equal(normalizeDirection('up'), 'E');
    assert.deepEqual(parseFrameName('char_knight_attack_E_04'), {category: 'char', entity: 'knight', action: 'attack', direction: 'E', frame: 4});
    assert.equal(parseFrameName('costume1'), null);
});

test('a new frame is numbered after its action/direction group and placed right after it', () => {
    const names = ['char_tera_idle_S_01', 'char_tera_idle_S_02', 'char_tera_jump_S_01', 'tera-a'];
    assert.deepEqual(nextFrame(names, {entity: 'tera', action: 'idle', direction: 'S'}), {name: 'char_tera_idle_S_03', index: 2});
    assert.deepEqual(nextFrame(names, {entity: 'tera', action: 'run', direction: 'S'}), {name: 'char_tera_run_S_01', index: 4});
});

test('drawings sit in the cell with a margin: characters on the ground line, effects centred', () => {
    const c = placeInCell({contentWidth: 100, contentHeight: 200, cellWidth: 256, cellHeight: 256});
    assert.deepEqual(c, {x: 66, y: 4, width: 124, height: 248});
    const wide = placeInCell({contentWidth: 400, contentHeight: 100, cellWidth: 256, cellHeight: 256});
    assert.equal(wide.y + wide.height, 256 - SPRITE_RULES.marginPx, 'feet on the ground line');
    const fx = placeInCell({contentWidth: 400, contentHeight: 100, cellWidth: 256, cellHeight: 256, role: 'effect'});
    assert.equal(fx.y, Math.round((256 - fx.height) / 2));
    assert.deepEqual(pivotPixels(256, 256), {x: 128, y: 256});
    assert.deepEqual(pivotPixels(256, 256, 'projectile'), {x: 128, y: 128});
    assert.ok(isPowerOfTwo(SPRITE_RULES.defaultCell));
});

test('clean alpha and frame checks', () => {
    const img = {data: new Uint8ClampedArray([255, 0, 0, 0, 10, 20, 30, 255])};
    cleanAlpha(img);
    assert.deepEqual([...img.data], [0, 0, 0, 0, 10, 20, 30, 255]);
    const ok = {name: 'char_tera_idle_S_01', width: 256, height: 256, rotationCenterX: 128, rotationCenterY: 256};
    assert.deepEqual(checkFrames([ok, {...ok, name: 'char_tera_idle_S_02'}]), []);
    const bad = checkFrames([ok, {...ok, name: 'jump', width: 200, rotationCenterY: 200}]);
    assert.equal(bad.length, 3);
});
