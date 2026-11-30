import test from 'node:test';
import assert from 'node:assert/strict';
import {
    compile, decompile, decompileToText, tokenize, BLOCKS, ALLOWED_OPCODES,
    contextFromProject, readScripts, writeScripts, deleteScript, validateProject, blockReference
} from '../src/index.js';

let counter = 0;
const ids = () => `id${counter++}`;

const roundTrip = (text, ctx = {}) => {
    const first = compile(text, ctx, {idGenerator: ids});
    assert.deepEqual(first.errors, [], `compile errors for:\n${text}`);
    return decompileToText(first.blocks);
};

test('tokenizer: groups, dropdowns, escapes and operators', () => {
    const t = tokenize('say [a \\] b] for ((1) + (2)) seconds');
    assert.deepEqual(t.map(x => x.type), ['word', 'group', 'word', 'group', 'word']);
    assert.equal(t[1].value, 'a ] b');
    assert.equal(t[3].content, '(1) + (2)');
    const d = tokenize('go to (random position v)');
    assert.equal(d[2].dropdown, true);
    assert.equal(d[2].value, 'random position');
    const cmp = tokenize('(x position) > (10)');
    assert.deepEqual(cmp.map(x => x.type === 'word' ? x.value : x.bracket), ['(', '>', '(']);
    const q = tokenize('touching (edge v)?');
    assert.equal(q[q.length - 1].value, '?');
});

const FRIENDLY = {_random_: 'random position', _mouse_: 'mouse-pointer', _edge_: 'edge', _myself_: 'myself', _stage_: 'Stage'};
const REF_EXAMPLE = {sprites: 'Apple', costumes: 'robot-a', sounds: 'pop', backdrops: 'backdrop1', variables: 'score'};

/** A valid DSL example for one argument. */
const exampleArg = spec => {
    switch (spec.kind) {
    case 'boolean': return '<mouse down?>';
    case 'menu': {
        const value = spec.special.length ? FRIENDLY[spec.special[0]] :
            spec.options.length ? spec.options[0] : REF_EXAMPLE[spec.refs[0]];
        return `(${value} v)`;
    }
    case 'field': return `[${spec.options.length ? String(spec.default).toLowerCase() : REF_EXAMPLE[spec.refs[0]]} v]`;
    case 'variable': return '[score v]';
    case 'list': return '[items v]';
    case 'broadcast': return '(win v)';
    case 'broadcastField': return '[win v]';
    case 'text': return '[hi]';
    case 'color': return '[#ff0000]';
    default: return '(7)';
    }
};

/** A small script that uses the block (reporters go into a "set" block, booleans into "wait until"). */
const exampleScript = block => {
    const body = block.text[0].split(/\s+/).map(part => {
        const m = /^%([A-Z][A-Z0-9_]*)$/.exec(part);
        if (!m) return part;
        return block.args[m[1]].kind === 'substack' ? '' : exampleArg(block.args[m[1]]);
    }).join(' ').replace(/ \?/g, '?').trim();
    if (block.shape === 'reporter') return `set [score v] to (${body})`;
    if (block.shape === 'boolean') return `wait until <${body}>`;
    if (block.shape === 'c' || block.shape === 'c-cap') return `${body}\n  next costume\nend`;
    return body;
};

test('every catalog block compiles from an example and round-trips through text', () => {
    const base = {
        sprites: ['Apple'], costumes: ['robot-a'], sounds: ['pop'], backdrops: ['backdrop1'],
        variables: [{id: 'v1', name: 'score', local: false}],
        lists: [{id: 'l1', name: 'items', local: false}],
        broadcasts: [{id: 'b1', name: 'win'}]
    };
    for (const block of BLOCKS) {
        if (block.internal) continue;
        const source = exampleScript(block);
        // Stage-only blocks are compiled for the Stage, everything else for a sprite.
        let ctx = base;
        let result = compile(source, ctx, {idGenerator: ids});
        if (!result.ok && /only works on the Stage/.test(result.errors[0].message)) {
            ctx = {...base, isStage: true};
            result = compile(source, ctx, {idGenerator: ids});
        }
        assert.deepEqual(result.errors, [], `${block.opcode}: ${source}`);
        assert.ok(Object.values(result.blocks).some(b => b.opcode === block.opcode), `${block.opcode} not produced by: ${source}`);
        const text = decompileToText(result.blocks);
        const again = compile(text, ctx, {idGenerator: ids});
        assert.deepEqual(again.errors, [], `${block.opcode}: recompiling "${text}"`);
        assert.equal(decompileToText(again.blocks), text, `${block.opcode}: unstable round trip`);
    }
});

test('decompile then compile gives the same text (stable round trip)', () => {
    const program = `when flag clicked
set [score v] to (0)
go to x: (0) y: (-120)
forever
  if <key (left arrow v) pressed?> then
    change x by (-10)
  end
  if <touching (Apple v)?> then
    change [score v] by (1)
    say (join [Score: ] (score)) for (1) seconds
  else
    turn right ((5) + (score)) degrees
  end
  if <<(score) > (9)> and <not <mouse down?>>> then
    broadcast (win v)
    stop [all v]
  end
end

when I receive [win v]
switch costume to (robot-a v)
change [color v] effect by (25)
set [pitch v] effect to (100)
say [You win!]`;
    const ctx = {sprites: ['Apple'], costumes: ['robot-a']};
    const once = roundTrip(program, ctx);
    assert.equal(once, program);
    assert.equal(roundTrip(once, ctx), once);
});

test('if/else, nested C blocks and caps', () => {
    const r = compile(`when flag clicked
repeat (3)
  if <mouse down?> then
    next costume
  else
    repeat until <(x position) > (100)>
      move (5) steps
    end
  end
end
delete this clone`, {}, {idGenerator: ids});
    assert.deepEqual(r.errors, []);
    const opcodes = Object.values(r.blocks).map(b => b.opcode);
    assert.ok(opcodes.includes('control_if_else'));
    assert.ok(opcodes.includes('control_repeat_until'));
});

test('look-alike blocks are told apart by their arguments', () => {
    const ctx = {lists: [{id: 'l1', name: 'items', local: false}]};
    const opcodesOf = text => Object.values(compile(text, ctx, {idGenerator: ids}).blocks).map(b => b.opcode);
    assert.ok(opcodesOf('say (length of [items v])').includes('data_lengthoflist'));
    assert.ok(opcodesOf('say (length of [hello])').includes('operator_length'));
    assert.ok(opcodesOf('change [pitch v] effect by (10)').includes('sound_changeeffectby'));
    assert.ok(opcodesOf('change [ghost v] effect by (10)').includes('looks_changeeffectby'));
    assert.ok(opcodesOf('say ([sqrt v] of (9))').includes('operator_mathop'));
    assert.ok(opcodesOf('say ([x position v] of (Stage v))').includes('sensing_of'));
});

test('errors name the line and suggest blocks', () => {
    const r = compile('when flag clicked\njump (10) steps', {}, {idGenerator: ids});
    assert.equal(r.ok, false);
    assert.equal(r.errors[0].line, 2);
    assert.match(r.errors[0].message, /unknown block "jump \(10\) steps"/);
    assert.match(r.errors[0].message, /move \(\) steps/);
});

test('unknown costumes, sounds and sprites are rejected with the allowed names', () => {
    const r = compile('switch costume to (dragon v)', {costumes: ['robot-a', 'robot-b']}, {idGenerator: ids});
    assert.equal(r.ok, false);
    assert.match(r.errors[0].message, /"dragon" is not a costume of this sprite. Allowed: .*"robot-a", "robot-b"/);
});

test('unknown variables in reporters are errors, set/change create them', () => {
    const bad = compile('say (lives)', {}, {idGenerator: ids});
    assert.equal(bad.ok, false);
    assert.match(bad.errors[0].message, /unknown reporter or variable "lives"/);
    const good = compile('say (lives)\nset [lives v] to (3)', {}, {idGenerator: ids});
    assert.deepEqual(good.errors, []);
    assert.deepEqual(good.created.variables.map(v => v.name), ['lives']);
});

test('sprite-only blocks are rejected on the Stage', () => {
    const r = compile('when flag clicked\nmove (10) steps', {isStage: true}, {idGenerator: ids});
    assert.equal(r.ok, false);
    assert.match(r.errors[0].message, /only works in a sprite/);
});

test('missing and extra "end" are fixed with a warning; code after caps is an error', () => {
    const warn = compile('when flag clicked\nforever\nmove (1) steps', {}, {idGenerator: ids});
    assert.equal(warn.ok, true);
    assert.equal(warn.warnings.length, 1);
    const extra = compile('when flag clicked\nmove (1) steps\nend', {}, {idGenerator: ids});
    assert.equal(extra.ok, true);
    assert.deepEqual(extra.warnings.map(w => w.fixed), [true]);
    assert.equal(compile('when flag clicked\nstop [all v]\nmove (1) steps', {}, {idGenerator: ids}).ok, false);
    assert.equal(compile('when flag clicked\nstop [other scripts in sprite v]\nmove (1) steps', {}, {idGenerator: ids}).ok, true);
});

test('the whitelist only contains catalog blocks and their menus', () => {
    for (const block of BLOCKS) assert.ok(ALLOWED_OPCODES.has(block.opcode));
    assert.ok(!ALLOWED_OPCODES.has('tw_getLastKeyPressed'));
});

const sampleProject = () => ({
    targets: [
        {isStage: true, name: 'Stage', variables: {g1: ['score', 0]}, lists: {}, broadcasts: {}, blocks: {},
            costumes: [{name: 'backdrop1'}], sounds: []},
        {isStage: false, name: 'Robot', variables: {}, lists: {}, broadcasts: {}, blocks: {},
            costumes: [{name: 'robot-a'}, {name: 'robot-b'}], sounds: [{name: 'pop'}]},
        {isStage: false, name: 'Apple', variables: {}, lists: {}, broadcasts: {}, blocks: {},
            costumes: [{name: 'apple'}], sounds: []}
    ],
    extensions: [],
    meta: {semver: '3.0.0'}
});

test('project helpers: context, write, read, replace, delete', () => {
    const project = sampleProject();
    const ctx = contextFromProject(project, 'Robot');
    assert.deepEqual(ctx.sprites, ['Apple']);
    assert.deepEqual(ctx.variables.map(v => v.name), ['score']);

    const added = writeScripts(project, 'Robot', 'when flag clicked\npen down\nbroadcast (go v)', {idGenerator: ids});
    assert.equal(added.ok, true);
    assert.deepEqual(project.targets[1].blocks, {}, 'input project is not changed');
    assert.deepEqual(added.project.extensions, ['pen']);
    assert.ok(Object.values(added.project.targets[0].broadcasts).includes('go'));

    const [script] = readScripts(added.project, 'Robot');
    assert.equal(script.text, 'when flag clicked\npen down\nbroadcast (go v)');

    const replaced = writeScripts(added.project, 'Robot', 'when this sprite clicked\nnext costume', {
        mode: 'replace', scriptId: script.id, idGenerator: ids
    });
    assert.equal(replaced.ok, true);
    assert.deepEqual(readScripts(replaced.project, 'Robot').map(s => s.text), ['when this sprite clicked\nnext costume']);

    const emptied = deleteScript(replaced.project, 'Robot', replaced.topLevelIds[0]);
    assert.deepEqual(emptied.targets[1].blocks, {});
});

test('validateProject flags blocks and extensions vanilla Scratch lacks', () => {
    const project = sampleProject();
    assert.equal(validateProject(project).ok, true);
    project.extensions.push('tw');
    project.targets[1].blocks.x = {opcode: 'tw_getLastKeyPressed', topLevel: true, inputs: {}, fields: {}};
    const result = validateProject(project);
    assert.equal(result.ok, false);
    assert.equal(result.issues.length, 2);
});

test('decompile marks scripts with unknown blocks as unsupported', () => {
    const scripts = decompile({
        a: {opcode: 'event_whenflagclicked', next: 'b', parent: null, inputs: {}, fields: {}, topLevel: true, x: 0, y: 0},
        b: {opcode: 'music_playDrumForBeats', next: null, parent: 'a', inputs: {}, fields: {}, topLevel: false}
    });
    assert.equal(scripts[0].supported, false);
    assert.match(scripts[0].text, /unsupported block: music_playDrumForBeats/);
});

test('projectMap, findReferences and diffProjects', async () => {
    const {projectMap, findReferences, diffProjects} = await import('../src/index.js');
    const base = sampleProject();
    const a = writeScripts(base, 'Robot', `when flag clicked
set [score v] to (0)
broadcast (start v)`, {idGenerator: ids}).project;
    const b = writeScripts(a, 'Apple', `when I receive [start v]
change [score v] by (1)
go to (Robot v)`, {idGenerator: ids}).project;

    const map = projectMap(b);
    assert.match(map, /Sprites: Robot, Apple/);
    assert.match(map, /Message "start": sent by Robot; received by Apple/);
    assert.match(map, /Variables for all sprites: score = 0/);
    assert.match(map, /- id "id\d+": when flag clicked \(3 blocks\)/);

    const score = findReferences(b, 'score');
    assert.deepEqual(score.map(r => `${r.sprite}:${r.use}`).sort(), ['Apple:writes', 'Robot:writes']);
    const robot = findReferences(b, 'Robot');
    assert.deepEqual(robot.map(r => `${r.sprite}:${r.opcode}`), ['Apple:motion_goto']);

    // The child changes a number and adds a script by hand.
    const edited = JSON.parse(JSON.stringify(b));
    const apple = edited.targets.find(t => t.name === 'Apple');
    const changeBlock = Object.values(apple.blocks).find(x => x.opcode === 'data_changevariableby');
    changeBlock.inputs.VALUE = [1, [4, '5']];
    const withNew = writeScripts(edited, 'Robot', 'when this sprite clicked\nnext costume', {idGenerator: ids}).project;
    const diff = diffProjects(b, withNew);
    assert.equal(diff.empty, false);
    assert.deepEqual(diff.scripts.map(s => `${s.sprite}:${s.change}`).sort(), ['Apple:changed', 'Robot:added']);
    assert.match(diff.scripts.find(s => s.change === 'changed').text, /change \[score v\] by \(5\)/);
    assert.equal(diffProjects(b, b).empty, true);

    // A new backdrop that is shown right away is a change too.
    const withBackdrop = JSON.parse(JSON.stringify(b));
    withBackdrop.targets[0].costumes.push({name: 'forest'});
    withBackdrop.targets[0].currentCostume = 1;
    const backdropDiff = diffProjects(b, withBackdrop);
    assert.equal(backdropDiff.empty, false);
    assert.deepEqual(backdropDiff.costumes, [
        {sprite: 'Stage', name: 'forest', change: 'added'},
        {sprite: 'Stage', name: 'forest', change: 'shown'}
    ]);
});
