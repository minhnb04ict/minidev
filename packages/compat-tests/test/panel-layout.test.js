// Where Devi's chat panel goes for each window width (pure logic, measured column widths).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {repoRoot} from './helpers.js';

const {planLayout, clampPanelWidth, PANEL} = await import(pathToFileURL(
    path.join(repoRoot, 'packages', 'editor', 'src', 'lib', 'minidev', 'ai', 'panel-layout.js')
).href);

const plan = (windowWidth, panelWidth, options = {}) => planLayout({
    windowWidth, panelWidth, open: true, stageIsLarge: true, mayChangeStage: true, ...options
});

test('the panel is never narrower than the minimum nor wider than half the window', () => {
    assert.equal(clampPanelWidth(100, 1600), PANEL.MIN);
    assert.equal(clampPanelWidth(5000, 1600), 800);
    assert.equal(clampPanelWidth(5000, 1366), 683);
    assert.equal(clampPanelWidth(NaN, 1600), PANEL.DEFAULT);
});

test('wide windows: panel beside a large stage; widening shrinks the stage, then floats', () => {
    assert.deepEqual(plan(1920, 340), {mode: 'column', width: 340, stage: 'large'});
    assert.deepEqual(plan(1920, 960), {mode: 'column', width: 960, stage: 'small'});
    assert.deepEqual(plan(1366, 340), {mode: 'column', width: 340, stage: 'large'});
    assert.deepEqual(plan(1366, 683), {mode: 'overlay', width: 683, stage: 'large'});
    assert.deepEqual(plan(1100, 340), {mode: 'column', width: 340, stage: 'small'});
});

test('small windows: the panel floats; closed, it is a round button that keeps the large stage', () => {
    assert.equal(plan(1024, 340).mode, 'overlay');
    assert.deepEqual(plan(1024, 340, {open: false}), {mode: 'button', width: 340, stage: 'large'});
    assert.deepEqual(plan(1920, 340, {open: false}), {mode: 'bar', width: 340, stage: 'large'});
});

test('right after the child picks the stage size, it is kept and only the panel moves', () => {
    assert.deepEqual(plan(1100, 340, {mayChangeStage: false}), {mode: 'overlay', width: 340, stage: null});
    assert.deepEqual(plan(1100, 340, {mayChangeStage: false, stageIsLarge: false}), {mode: 'column', width: 340, stage: null});
});
