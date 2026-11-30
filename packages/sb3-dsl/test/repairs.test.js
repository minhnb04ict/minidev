// Slips AI models often make, fixed on the fly (each fix is reported as a warning with fixed: true),
// so a free model does not spend a whole request to correct them.
import test from 'node:test';
import assert from 'node:assert/strict';
import {compile, decompileToText} from '../src/index.js';

const fixedOf = r => r.warnings.filter(w => w.fixed).map(w => w.message);

test('missing "then", extra "end", "-(x)", "((x))", a variable written as [x v], a choice written as (x)', () => {
    const r = compile(`when flag clicked
set [điểm v] to (0)
forever
  change y by (-(5))
  if <(x position) > (180)>
    say (join [Điểm: ] [điểm v])
    say ((điểm))
    switch costume to (wave)
  end
end
end`, {costumes: ['idle', 'wave']});
    assert.deepEqual(r.errors, []);
    assert.equal(fixedOf(r).length, 6, fixedOf(r).join('\n'));
    assert.equal(decompileToText(r.blocks), `when flag clicked
set [điểm v] to (0)
forever
  change y by ((0) - (5))
  if <(x position) > (180)> then
    say (join [Điểm: ] (điểm))
    say (điểm)
    switch costume to (wave v)
  end
end`);
});

test('real mistakes are still errors (no guessing)', () => {
    assert.match(compile('when flag clicked\nsay [x v]').errors[0].message, /unknown reporter or variable "x"/, 'no variable "x"');
    assert.match(compile('when flag clicked\nswitch costume to (jump)', {costumes: ['idle']}).errors[0].message, /unknown reporter or variable "jump"/);
    assert.match(compile('when flag clicked\nif <(x position) > (1)> then\nfly\nend').errors[0].message, /unknown block "fly"/);
});

test('natural phrasings models use are read as the real blocks (and written back the Scratch way)', () => {
    const r = compile('when key (space v) pressed\nset direction to (90)\nwait (0.3)');
    assert.deepEqual(r.errors, []);
    assert.equal(decompileToText(r.blocks), 'when [space v] key pressed\npoint in direction (90)\nwait (0.3) seconds');
});

test('a reporter or variable inside text becomes a join (Scratch would say "(answer)" word for word)', () => {
    const r = compile('when flag clicked\nask [Tên?] and wait\nset [điểm v] to (0)\nsay [Chào (answer)!]\nsay [Bạn (có) khỏe không]');
    assert.deepEqual(r.errors, []);
    assert.equal(decompileToText(r.blocks).split('\n').slice(3).join('\n'),
        'say (join [Chào ] (join (answer) [!]))\nsay [Bạn (có) khỏe không]');
});

test('glued operators and an expression without its own brackets are read as meant', () => {
    const r = compile('when flag clicked\nset [a v] to (1)\nchange y by (-1*(a))\nchange y by (a) * (-1)');
    assert.deepEqual(r.errors, []);
    assert.match(decompileToText(r.blocks), /change y by \(\(-1\) \* \(a\)\)\nchange y by \(\(a\) \* \(-1\)\)/);
});

test('a reporter block with inputs inside text becomes a join too; ordinary brackets stay text', () => {
    const r = compile('when this sprite clicked\nsay [Tung được: (pick random (1) to (6))!]\nsay [a (b (c)) d]');
    assert.deepEqual(r.errors, []);
    assert.equal(decompileToText(r.blocks).split('\n').slice(1).join('\n'),
        'say (join [Tung được: ] (join (pick random (1) to (6)) [!]))\nsay [a (b (c)) d]');
});
