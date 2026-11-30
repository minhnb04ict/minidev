import test from 'node:test';
import assert from 'node:assert/strict';
import {compile, readScripts, writeScripts, deleteScript, checkProject, blockReference} from '../src/index.js';

const project = () => ({
    targets: [
        {isStage: true, name: 'Stage', variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {}, costumes: [{name: 'b'}], sounds: []},
        {isStage: false, name: 'TeRa', variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {}, costumes: [{name: 'c'}], sounds: []}
    ],
    extensions: [],
    meta: {}
});
const byOpcode = (blocks, opcode) => Object.entries(blocks).filter(([, b]) => b.opcode === opcode);

const JUMP = `define nhảy (độ cao) <nhanh> // Nhảy lên rồi rơi xuống
change y by (độ cao)
if <nhanh> then
  wait (0.1) seconds
else
  wait (0.5) seconds
end
change y by ((0) - (độ cao))`;

test('a custom block becomes a definition, a prototype with its inputs, and calls that match it', () => {
    const r = compile(`${JUMP}\n\nwhen flag clicked\nnhảy (30) <key (space v) pressed?>\nnhảy (10) <>`);
    assert.deepEqual(r.errors, []);
    const [[defId, def]] = byOpcode(r.blocks, 'procedures_definition');
    assert.ok(def.topLevel);
    const proto = r.blocks[def.inputs.custom_block[1]];
    assert.equal(proto.opcode, 'procedures_prototype');
    assert.equal(proto.shadow, true);
    assert.equal(proto.parent, defId);
    const m = proto.mutation;
    assert.equal(m.proccode, 'nhảy %s %b');
    assert.deepEqual(JSON.parse(m.argumentnames), ['độ cao', 'nhanh']);
    assert.deepEqual(JSON.parse(m.argumentdefaults), ['', 'false']);
    assert.equal(m.warp, 'false');
    const argIds = JSON.parse(m.argumentids);
    assert.deepEqual(argIds.map(id => r.blocks[proto.inputs[id][1]].opcode), ['argument_reporter_string_number', 'argument_reporter_boolean']);

    // Inside the definition, the inputs are argument reporters (not variables).
    const used = byOpcode(r.blocks, 'argument_reporter_string_number').filter(([, b]) => !b.shadow);
    assert.equal(used.length, 2);
    assert.ok(used.every(([, b]) => b.fields.VALUE[0] === 'độ cao'));
    assert.equal(byOpcode(r.blocks, 'argument_reporter_boolean').filter(([, b]) => !b.shadow).length, 1);
    assert.deepEqual(r.created.variables, [], 'no variable named after an input');

    const calls = byOpcode(r.blocks, 'procedures_call').map(([, b]) => b);
    assert.equal(calls.length, 2);
    for (const call of calls) {
        assert.equal(call.mutation.proccode, 'nhảy %s %b');
        assert.deepEqual(JSON.parse(call.mutation.argumentids), argIds, 'calls use the definition\'s input ids');
    }
    assert.deepEqual(calls[0].inputs[argIds[0]], [1, [10, '30']]);
    assert.equal(r.blocks[calls[0].inputs[argIds[1]][1]].opcode, 'sensing_keypressed');
    assert.equal(calls[1].inputs[argIds[1]], undefined, 'empty boolean input');
    assert.ok(r.comments[def.comment], 'the definition keeps its comment');
});

test('custom blocks read back as the same text and compile again the same way', () => {
    const text = `define vẽ hình vuông (cạnh) run without screen refresh\nrepeat (4)\n  move (cạnh) steps\n  turn right (90) degrees\nend\n\nwhen flag clicked\nvẽ hình vuông (50)`;
    const p = writeScripts(project(), 'TeRa', text).project;
    const scripts = readScripts(p, 'TeRa');
    assert.ok(scripts.every(s => s.supported));
    assert.equal(scripts.map(s => s.text).join('\n\n'), text);
    const proto = byOpcode(p.targets[1].blocks, 'procedures_prototype')[0][1];
    assert.equal(proto.mutation.warp, 'true');
});

test('a call may come before its definition, and later scripts call custom blocks the sprite already has', () => {
    const first = writeScripts(project(), 'TeRa', `when flag clicked\nchào [Bạn]\n\ndefine chào (tên)\nsay (join [Xin chào ] (tên))`);
    assert.deepEqual(first.errors, []);
    const second = writeScripts(first.project, 'TeRa', 'when this sprite clicked\nchào [TeRa]');
    assert.deepEqual(second.errors, []);
});

test('clear errors: unknown call lists the custom blocks, duplicates, Scratch names, wrong input kinds', () => {
    const unknown = compile('define chào (tên)\nsay (tên)\n\nwhen flag clicked\nchao (1)');
    assert.match(unknown.errors[0].message, /Custom blocks of this sprite: "chào \(tên\)"/);
    assert.equal(unknown.errors[0].line, 5);

    const twice = compile('define a (x)\nsay (x)\n\ndefine a (y)\nsay (y)');
    assert.match(twice.errors[0].message, /defined twice/);

    assert.match(compile('define move (n) steps').errors[0].message, /already a Scratch block/);
    assert.match(compile('define đi (n)\nif <n> then\nend').errors[0].message, /number\/text input/);
    assert.match(compile('define đi [n v]').errors[0].message, /not a dropdown/);
    assert.match(compile('define (n)').errors[0].message, /needs a name made of words/);

    // A broken definition reports one error, not one per line of its body.
    const broken = compile('define (n)\nrepeat (n)\n  move (n) steps\nend\n\nwhen flag clicked\nsay [ok]');
    assert.equal(broken.errors.length, 1);

    const p = writeScripts(project(), 'TeRa', 'define chào (tên)\nsay (tên)').project;
    const again = writeScripts(p, 'TeRa', 'define chào (tên)\nthink (tên)');
    assert.equal(again.ok, false);
    assert.match(again.errors[0].message, /already exists in this sprite .*replace_script/);
});

test('rewriting a definition keeps the calls working; renaming it asks to fix the calls; deleting it is refused', () => {
    let p = writeScripts(project(), 'TeRa', `define chào (tên)\nsay (tên)\n\nwhen flag clicked\nchào [A]`).project;
    const defId = readScripts(p, 'TeRa')[0].id;
    const callBefore = byOpcode(p.targets[1].blocks, 'procedures_call')[0][1];

    const same = writeScripts(p, 'TeRa', 'define chào (tên)\nthink (tên)', {mode: 'replace', scriptId: defId});
    assert.deepEqual(same.errors, []);
    assert.deepEqual(same.warnings, []);
    const proto = byOpcode(same.project.targets[1].blocks, 'procedures_prototype')[0][1];
    assert.equal(proto.mutation.argumentids, callBefore.mutation.argumentids, 'same input ids');
    p = same.project;

    const newDefId = readScripts(p, 'TeRa').find(s => s.text.startsWith('define')).id;
    const renamed = writeScripts(p, 'TeRa', 'define chào bạn (tên)\nsay (tên)', {mode: 'replace', scriptId: newDefId});
    assert.equal(renamed.ok, true);
    assert.match(renamed.warnings[0].message, /^FIX NOW: .*"chào \(\)"/);

    assert.throws(() => deleteScript(p, 'TeRa', newDefId), /which this script defines/);
});

test('project checks: messages nobody hears or sends, variables never set, custom blocks never used', () => {
    const r = writeScripts(project(), 'TeRa', `when flag clicked
broadcast (bắt đầu v)
show variable [điểm v]
say (điểm)

when I receive [kết thúc v]
say [hết]

define nhảy
change y by (10)`);
    assert.equal(r.ok, true);
    const messages = r.warnings.map(w => w.message);
    assert.ok(messages.some(m => /message "bắt đầu" is sent but no script/.test(m)), messages.join('\n'));
    assert.ok(messages.some(m => /no script sends message "kết thúc"/.test(m)));
    assert.ok(messages.some(m => /variable "điểm" is used but never set/.test(m)));
    assert.ok(messages.some(m => /"nhảy" of TeRa is defined but never used/.test(m)));

    // Only new problems are reported; fixing one makes it go away.
    const fixed = writeScripts(r.project, 'TeRa', 'when I receive [bắt đầu v]\nset [điểm v] to (1)\nnhảy\nbroadcast (kết thúc v)');
    assert.deepEqual(fixed.warnings, []);
    assert.deepEqual(checkProject(fixed.project), []);
});

test('the block reference shows how to write custom blocks', () => {
    assert.match(blockReference(), /## My Blocks[\s\S]*define jump \(height\) <fast>/);
});

test('bare numbers are read as number slots (a common AI slip); a missing bracket gets a clear hint', () => {
    const ok = compile('define nhảy (cao)\nchange y by (0 - (cao))\n\nwhen flag clicked\nset [a v] to 5\nnhảy 50\nsay (days since 2000)');
    assert.deepEqual(ok.errors, []);
    const sub = byOpcode(ok.blocks, 'operator_subtract')[0][1];
    assert.deepEqual(sub.inputs.NUM1, [1, [4, '0']]);
    assert.equal(byOpcode(ok.blocks, 'sensing_dayssince2000').length, 1, '"2000" stays part of the block name');
    const call = byOpcode(ok.blocks, 'procedures_call')[0][1];
    assert.deepEqual(Object.values(call.inputs)[0], [1, [10, '50']]);
    // Without its own brackets the expression is wrapped (a fix); when that cannot work, the hint explains.
    assert.equal(compile('when flag clicked\nchange y by (-1) * (3)').ok, true);
    const bad = compile('when flag clicked\nmove (2) + (3) steps');
    assert.match(bad.errors[0].message, /Put an expression in its own brackets/);
});

test('counting presses in a script that then waits is flagged (Scratch ignores presses while it runs)', () => {
    const p = writeScripts(project(), 'TeRa', 'when [space v] key pressed\nchange [số lần v] by (1)\nsay (số lần) for (2) seconds').project;
    assert.ok(checkProject(p).some(w => /counts presses or clicks but then waits \(looks_sayforsecs\)/.test(w)));
    const ok = writeScripts(project(), 'TeRa', 'when [space v] key pressed\nchange [số lần v] by (1)\nsay (số lần)').project;
    assert.ok(!checkProject(ok).some(w => /counts presses/.test(w)));
    const greeting = writeScripts(project(), 'TeRa', 'when this sprite clicked\nsay [Xin chào!] for (2) seconds').project;
    assert.ok(!checkProject(greeting).some(w => /counts presses/.test(w)), 'waiting without counting is fine');
});

test('"counter" read but never increased is flagged (models mistake it for a loop index)', () => {
    const p = writeScripts(project(), 'TeRa', 'when flag clicked\nset [tổng v] to (0)\nrepeat (10)\n  change [tổng v] by (counter)\nend').project;
    assert.ok(checkProject(p).some(w => /^FIX NOW: "counter" is used but never increased/.test(w)));
});
