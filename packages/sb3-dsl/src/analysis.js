/**
 * Project-level views for an AI agent:
 * - projectMap: a short overview of the whole project (what the agent always sees),
 * - findReferences: every place a variable, list, message, sprite, costume or sound is used,
 * - diffProjects: what changed between two versions (for example, what the child edited by hand).
 */
import {decompile} from './decompiler.js';
import {PRIMITIVE} from './catalog.js';

const targetName = t => (t.isStage ? 'Stage' : t.name);

const countBlocks = (blocks, rootId) => {
    let n = 0;
    const stack = [rootId];
    const seen = new Set();
    while (stack.length) {
        const id = stack.pop();
        const b = blocks[id];
        if (typeof id !== 'string' || seen.has(id) || !b || Array.isArray(b)) continue;
        seen.add(id);
        if (!b.shadow) n++;
        if (b.next) stack.push(b.next);
        for (const input of Object.values(b.inputs || {})) {
            if (typeof input[1] === 'string') stack.push(input[1]);
            if (typeof input[2] === 'string') stack.push(input[2]);
        }
    }
    return n;
};

/** Top block id -> its script's block ids (to know which script a block belongs to). */
const scriptOfBlock = blocks => {
    const owner = new Map();
    for (const [id, b] of Object.entries(blocks || {})) {
        if (Array.isArray(b) || !b.topLevel) continue;
        const stack = [id];
        while (stack.length) {
            const cur = stack.pop();
            const blk = blocks[cur];
            if (typeof cur !== 'string' || owner.has(cur) || !blk || Array.isArray(blk)) continue;
            owner.set(cur, id);
            if (blk.next) stack.push(blk.next);
            for (const input of Object.values(blk.inputs || {})) {
                if (typeof input[1] === 'string') stack.push(input[1]);
                if (typeof input[2] === 'string') stack.push(input[2]);
            }
        }
    }
    return owner;
};

/** Every name a block mentions: [{kind, name}] (variables, lists, messages, menu values). */
const namesInBlock = block => {
    const out = [];
    for (const [field, value] of Object.entries(block.fields || {})) {
        if (!Array.isArray(value)) continue;
        if (field === 'VARIABLE') out.push({kind: 'variable', name: value[0]});
        else if (field === 'LIST') out.push({kind: 'list', name: value[0]});
        else if (field === 'BROADCAST_OPTION') out.push({kind: 'message', name: value[0]});
        else if (block.shadow) out.push({kind: 'menu', name: value[0]});
        else if (field === 'PROPERTY' || field === 'BACKDROP') out.push({kind: 'menu', name: value[0]});
    }
    for (const input of Object.values(block.inputs || {})) {
        for (const part of input.slice(1)) {
            if (!Array.isArray(part)) continue;
            if (part[0] === PRIMITIVE.variable) out.push({kind: 'variable', name: part[1]});
            if (part[0] === PRIMITIVE.list) out.push({kind: 'list', name: part[1]});
            if (part[0] === PRIMITIVE.broadcast) out.push({kind: 'message', name: part[1]});
        }
    }
    return out;
};

const SENDS = new Set(['event_broadcast', 'event_broadcastandwait']);
const WRITES = new Set(['data_setvariableto', 'data_changevariableby', 'data_addtolist', 'data_deleteoflist',
    'data_deletealloflist', 'data_insertatlist', 'data_replaceitemoflist']);

/**
 * Where a name is used.
 * @param {object} project project.json
 * @param {string} name A variable, list, message, sprite, costume, sound or backdrop name.
 * @returns {Array<{sprite: string, scriptId: string, script: string, opcode: string, kind: string, use: string}>}
 *   use: 'sends' / 'receives' for messages, 'writes' / 'reads' for variables and lists, 'uses' otherwise.
 */
export const findReferences = (project, name) => {
    const refs = [];
    for (const target of project.targets) {
        const blocks = target.blocks || {};
        const owner = scriptOfBlock(blocks);
        const firstLines = new Map(decompile(blocks).map(s => [s.id, s.text.split('\n')[0]]));
        for (const [id, block] of Object.entries(blocks)) {
            if (Array.isArray(block)) {
                if (block[1] === name) {
                    refs.push({sprite: targetName(target), scriptId: id, script: `(${name})`, opcode: 'data_variable', kind: 'variable', use: 'reads'});
                }
                continue;
            }
            for (const found of namesInBlock(block)) {
                if (found.name !== name) continue;
                // A menu shadow belongs to its parent block.
                const realOpcode = block.shadow && block.parent && blocks[block.parent] ? blocks[block.parent].opcode : block.opcode;
                let use = 'uses';
                if (found.kind === 'message') use = SENDS.has(realOpcode) ? 'sends' : 'receives';
                if (found.kind === 'variable' || found.kind === 'list') use = WRITES.has(realOpcode) ? 'writes' : 'reads';
                const scriptId = owner.get(id) || id;
                refs.push({
                    sprite: targetName(target), scriptId, script: firstLines.get(scriptId) || '',
                    opcode: realOpcode, kind: found.kind, use
                });
            }
        }
    }
    return refs;
};

const formatValue = v => (Array.isArray(v) ? `[${v.slice(0, 5).join(', ')}${v.length > 5 ? ', ...' : ''}]` : JSON.stringify(v));

/**
 * A compact text overview of the project. Kept short on purpose: the agent reads details with tools.
 * @param {object} project project.json
 * @returns {string}
 */
export const projectMap = project => {
    const stage = project.targets.find(t => t.isStage);
    const sprites = project.targets.filter(t => !t.isStage);
    const lines = [];
    lines.push(`Sprites: ${sprites.map(s => s.name).join(', ') || '(none)'}`);
    lines.push(`Backdrops: ${(stage.costumes || []).map(c => c.name).join(', ')}` +
        ` (current: ${stage.costumes && stage.costumes[stage.currentCostume || 0] ? stage.costumes[stage.currentCostume || 0].name : '-'})`);
    if (project.extensions && project.extensions.length) lines.push(`Extensions: ${project.extensions.join(', ')}`);

    const vars = Object.values(stage.variables || {});
    if (vars.length) lines.push(`Variables for all sprites: ${vars.map(v => `${v[0]} = ${formatValue(v[1])}`).join('; ')}`);
    const lists = Object.values(stage.lists || {});
    if (lists.length) lines.push(`Lists for all sprites: ${lists.map(l => `${l[0]} = ${formatValue(l[1])}`).join('; ')}`);

    const messages = Object.values(stage.broadcasts || {});
    for (const message of messages) {
        const refs = findReferences(project, message).filter(r => r.kind === 'message');
        const senders = [...new Set(refs.filter(r => r.use === 'sends').map(r => r.sprite))];
        const receivers = [...new Set(refs.filter(r => r.use === 'receives').map(r => r.sprite))];
        lines.push(`Message "${message}": sent by ${senders.join(', ') || 'nobody'}; received by ${receivers.join(', ') || 'nobody'}`);
    }

    for (const target of [...sprites, stage]) {
        lines.push('');
        if (target.isStage) {
            lines.push('Stage:');
        } else {
            const costume = target.costumes[target.currentCostume || 0];
            lines.push(`Sprite "${target.name}": x ${Math.round(target.x || 0)}, y ${Math.round(target.y || 0)}, ` +
                `size ${Math.round(target.size || 100)}%, ${target.visible === false ? 'hidden' : 'shown'}, costume ${costume ? costume.name : '-'}`);
            lines.push(`  costumes: ${target.costumes.map(c => c.name).join(', ')}`);
        }
        if ((target.sounds || []).length) lines.push(`  sounds: ${target.sounds.map(s => s.name).join(', ')}`);
        if (!target.isStage) {
            const localVars = Object.values(target.variables || {});
            if (localVars.length) lines.push(`  variables for this sprite only: ${localVars.map(v => `${v[0]} = ${formatValue(v[1])}`).join('; ')}`);
            const localLists = Object.values(target.lists || {});
            if (localLists.length) lines.push(`  lists for this sprite only: ${localLists.map(l => l[0]).join(', ')}`);
        }
        const scripts = decompile(target.blocks || {});
        if (!scripts.length) {
            lines.push('  scripts: none');
            continue;
        }
        lines.push('  scripts:');
        for (const s of scripts) {
            const n = countBlocks(target.blocks, s.id);
            lines.push(`  - id ${JSON.stringify(s.id)}: ${s.text.split('\n')[0]} (${n} block${n === 1 ? '' : 's'})${s.supported ? '' : ' [has blocks the assistant cannot edit]'}`);
        }
    }
    return lines.join('\n');
};

/**
 * What changed from `before` to `after`: sprites, scripts (moving a script around is not a change),
 * costumes and backdrops (added, removed, or which one is shown).
 * @returns {{sprites: {added: string[], removed: string[]}, scripts: Array<{sprite: string, id: string,
 *   change: 'added'|'removed'|'changed', text: string}>,
 *   costumes: Array<{sprite: string, name: string, change: 'added'|'removed'|'shown'}>, empty: boolean}}
 */
export const diffProjects = (before, after) => {
    const names = p => new Set(p.targets.map(targetName));
    const b = names(before);
    const a = names(after);
    const sprites = {
        added: [...a].filter(n => !b.has(n)),
        removed: [...b].filter(n => !a.has(n))
    };
    const scripts = [];
    for (const target of after.targets) {
        const name = targetName(target);
        const old = before.targets.find(t => targetName(t) === name);
        const oldScripts = new Map(old ? decompile(old.blocks || {}).map(s => [s.id, s.text]) : []);
        const newScripts = decompile(target.blocks || {});
        for (const s of newScripts) {
            if (!oldScripts.has(s.id)) scripts.push({sprite: name, id: s.id, change: 'added', text: s.text});
            else if (oldScripts.get(s.id) !== s.text) scripts.push({sprite: name, id: s.id, change: 'changed', text: s.text});
            oldScripts.delete(s.id);
        }
        for (const [id, text] of oldScripts) scripts.push({sprite: name, id, change: 'removed', text});
    }
    const costumes = [];
    for (const target of after.targets) {
        const name = targetName(target);
        const old = before.targets.find(t => targetName(t) === name);
        if (!old) continue; // a new sprite is reported as a sprite
        const oldNames = (old.costumes || []).map(c => c.name);
        const newNames = (target.costumes || []).map(c => c.name);
        for (const n of newNames) if (!oldNames.includes(n)) costumes.push({sprite: name, name: n, change: 'added'});
        for (const n of oldNames) if (!newNames.includes(n)) costumes.push({sprite: name, name: n, change: 'removed'});
        const shownBefore = oldNames[old.currentCostume || 0];
        const shownAfter = newNames[target.currentCostume || 0];
        if (shownAfter !== shownBefore) costumes.push({sprite: name, name: shownAfter, change: 'shown'});
    }
    return {
        sprites, scripts, costumes,
        empty: !sprites.added.length && !sprites.removed.length && !scripts.length && !costumes.length
    };
};

/**
 * Likely mistakes across the whole project (a script that can never run, a message nobody hears...).
 * They are warnings: the project still works, but it probably does not do what was meant.
 * @param {object} project project.json
 * @returns {string[]}
 */
export const checkProject = project => {
    const warnings = [];
    const sent = new Set();
    const received = new Map(); // message -> sprite names
    let dynamicSend = false;
    const varReads = new Set();
    const varWrites = new Set();
    for (const target of project.targets) {
        const blocks = target.blocks || {};
        const procs = new Map(); // proccode -> shown text
        const calls = new Set();
        for (const block of Object.values(blocks)) {
            if (Array.isArray(block)) {
                if (block[0] === PRIMITIVE.variable) varReads.add(block[1]);
                continue;
            }
            if (SENDS.has(block.opcode)) {
                const input = block.inputs.BROADCAST_INPUT;
                if (input && input[0] === 1 && Array.isArray(input[1])) sent.add(input[1][1]);
                else if (input) dynamicSend = true;
            }
            if (block.opcode === 'event_whenbroadcastreceived' && block.fields.BROADCAST_OPTION) {
                const name = block.fields.BROADCAST_OPTION[0];
                if (!received.has(name)) received.set(name, []);
                received.get(name).push(targetName(target));
            }
            if (block.opcode === 'data_variable') varReads.add(block.fields.VARIABLE[0]);
            if (block.opcode === 'data_setvariableto' || block.opcode === 'data_changevariableby') varWrites.add(block.fields.VARIABLE[0]);
            for (const input of Object.values(block.inputs || {})) {
                for (const part of input.slice(1)) {
                    if (Array.isArray(part) && part[0] === PRIMITIVE.variable) varReads.add(part[1]);
                }
            }
            if (block.opcode === 'procedures_prototype' && block.mutation) {
                procs.set(block.mutation.proccode, block.mutation.proccode.replace(/%[sbn]/g, '()'));
            }
            if (block.opcode === 'procedures_call' && block.mutation) calls.add(block.mutation.proccode);
        }
        for (const proccode of calls) {
            if (!procs.has(proccode)) {
                warnings.push(`${targetName(target)} calls the custom block "${proccode.replace(/%[sbn]/g, '()')}", which is no longer defined`);
            }
        }
        for (const [proccode, shown] of procs) {
            if (!calls.has(proccode)) warnings.push(`the custom block "${shown}" of ${targetName(target)} is defined but never used`);
        }
    }
    for (const name of sent) {
        if (!received.has(name)) warnings.push(`message "${name}" is sent but no script has "when I receive [${name} v]"`);
    }
    if (!dynamicSend) {
        for (const [name, sprites] of received) {
            if (!sent.has(name)) {
                warnings.push(`no script sends message "${name}": "when I receive [${name} v]" in ${sprites.join(', ')} never runs`);
            }
        }
    }
    for (const name of varReads) {
        if (!varWrites.has(name)) warnings.push(`variable "${name}" is used but never set or changed: it always keeps its starting value`);
    }
    // The hidden "counter" block is not a loop index: read without "increment counter" it is always 0.
    const all = project.targets.flatMap(t => Object.values(t.blocks || {}).filter(b => !Array.isArray(b)).map(b => b.opcode));
    if (all.includes('control_get_counter') && !all.includes('control_incr_counter')) {
        warnings.push('FIX NOW: "counter" is used but never increased ("increment counter"), so it is always 0. ' +
            'For a loop index or a total, use a variable (set / change).');
    }
    warnings.push(...missedPresses(project));
    return warnings;
};

// Blocks that keep a script busy for a while.
const WAITING = new Set(['looks_sayforsecs', 'looks_thinkforsecs', 'control_wait', 'control_wait_until',
    'motion_glidesecstoxy', 'motion_glideto', 'sound_playuntildone', 'event_broadcastandwait', 'looks_switchbackdroptoandwait']);
const PRESS_HATS = new Set(['event_whenkeypressed', 'event_whenthisspriteclicked', 'event_whenstageclicked']);
const PRESS_CHECKS = new Set(['sensing_keypressed', 'sensing_mousedown']);

/** Every block id of the script starting at rootId (next blocks, inputs, nested stacks). */
const scriptBlocks = (blocks, rootId) => {
    const out = [];
    const seen = new Set();
    const stack = [rootId];
    while (stack.length) {
        const id = stack.pop();
        const b = blocks[id];
        if (typeof id !== 'string' || seen.has(id) || !b || Array.isArray(b)) continue;
        seen.add(id);
        out.push(b);
        if (b.next) stack.push(b.next);
        for (const input of Object.values(b.inputs || {})) {
            if (typeof input[1] === 'string') stack.push(input[1]);
        }
    }
    return out;
};

/**
 * A script that counts key presses or clicks but then waits ("say ... for 2 seconds"): while it runs, Scratch
 * ignores the same key or click (and a "key pressed?" check is not looked at), so quick presses are missed.
 */
const missedPresses = project => {
    const warnings = [];
    for (const target of project.targets) {
        const blocks = target.blocks || {};
        const firstLines = new Map(decompile(blocks).map(s => [s.id, s.text.split('\n')[0]]));
        for (const [id, top] of Object.entries(blocks)) {
            if (Array.isArray(top) || !top.topLevel) continue;
            const all = scriptBlocks(blocks, id);
            const opcodes = new Set(all.map(b => b.opcode));
            const byPress = PRESS_HATS.has(top.opcode) || [...opcodes].some(o => PRESS_CHECKS.has(o));
            const counts = opcodes.has('data_changevariableby');
            const waits = [...opcodes].filter(o => WAITING.has(o));
            if (byPress && counts && waits.length) {
                warnings.push(`FIX NOW: the script "${firstLines.get(id) || top.opcode}" of ${targetName(target)} counts presses or clicks ` +
                    `but then waits (${waits.join(', ')}): presses during the wait are missed. Count, then use "say" without ` +
                    'seconds, or move the slow part to another script (broadcast a message).');
            }
        }
    }
    return warnings;
};
