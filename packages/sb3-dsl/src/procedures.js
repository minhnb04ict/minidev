/**
 * Custom blocks ("My Blocks"), written like scratchblocks:
 *
 *   define jump (height) <fast>                       // a definition: (…) is a number/text input, <…> a boolean
 *   define draw square (size) run without screen refresh
 *     repeat (4)
 *       move (size) steps                             // (size) and <fast> are the inputs inside the definition
 *       turn right (90) degrees
 *     end
 *
 *   jump (10) <touching (edge v)?>                    // a call
 *
 * In project.json a definition is procedures_definition -> procedures_prototype (mutation with proccode
 * "jump %s %b", argument ids/names/defaults, warp) with argument_reporter_* shadows; a call is
 * procedures_call with the same proccode and argument ids, its inputs keyed by those ids. Custom blocks
 * belong to one sprite.
 */
import {templateKey, TEMPLATE_INDEX} from './catalog.js';
import {tokenize} from './tokenizer.js';

export const NO_REFRESH = 'run without screen refresh';

/** Lookup key of a proccode, the same as a line calling it ("jump %s %b" -> "jump % %"), or null. */
export const procKey = proccode => {
    try {
        const text = proccode.replace(/%[sbn]/g, m => (m === '%b' ? '<x>' : '(x)'));
        return templateKey(tokenize(text).map(t => (t.type === 'word' ? t.value.toLowerCase() : {arg: true})));
    } catch (e) {
        return null; // a label Scratch allows but the DSL cannot write (brackets...)
    }
};

/** Input kinds of a proccode in order: 's' (number/text) or 'b' (boolean). */
export const procKinds = proccode => (proccode.match(/%[sbn]/g) || []).map(m => (m === '%b' ? 'b' : 's'));

/**
 * Reads the text after "define".
 * @param {string} text for example "jump (height) <fast> run without screen refresh"
 * @returns {{proccode: string, names: string[], kinds: string[], warp: boolean}}
 * @throws {Error} with a message for the AI
 */
export const parseDefine = text => {
    let body = text.trim();
    let warp = false;
    if (body.toLowerCase().endsWith(NO_REFRESH)) {
        warp = true;
        body = body.slice(0, -NO_REFRESH.length).trim();
    }
    const tokens = tokenize(body);
    const parts = [];
    const names = [];
    const kinds = [];
    for (const t of tokens) {
        if (t.type === 'word') {
            if (/%/.test(t.value)) throw new Error('a custom block name cannot contain "%"');
            if (t.value === '?' && parts.length) parts[parts.length - 1] += '?';
            else parts.push(t.value);
            continue;
        }
        if (t.dropdown) throw new Error(`an input of a custom block is a name, like (size) or <fast>, not a dropdown "${t.content}"`);
        const name = (t.bracket === '[' ? t.value : t.content).trim();
        if (!name) throw new Error('an input of a custom block needs a name, like (size)');
        if (/[()[\]<>]/.test(name)) throw new Error(`the input name "${name}" cannot contain brackets`);
        if (names.includes(name)) throw new Error(`two inputs are named "${name}"`);
        names.push(name);
        kinds.push(t.bracket === '<' ? 'b' : 's');
        parts.push(t.bracket === '<' ? '%b' : '%s');
    }
    if (!parts.some(p => !p.startsWith('%'))) {
        throw new Error('a custom block needs a name made of words, like "define jump (height)"');
    }
    const proccode = parts.join(' ');
    const key = procKey(proccode);
    if (TEMPLATE_INDEX.has(key)) {
        throw new Error(`"${proccode.replace(/%[sb]/g, '()')}" is already a Scratch block; give the custom block another name`);
    }
    return {proccode, names, kinds, warp};
};

/** How a custom block looks in DSL text, with each input filled by fill(kind, index). */
export const procText = (proccode, fill) => {
    let i = 0;
    return proccode.replace(/%[sbn]/g, m => fill(m === '%b' ? 'b' : 's', i++));
};

const parseJson = (text, fallback) => {
    try {
        const value = JSON.parse(text);
        return Array.isArray(value) ? value : fallback;
    } catch (e) {
        return fallback;
    }
};

/**
 * Custom blocks defined in a target.
 * @param {object} blocks the target's blocks
 * @returns {Array<{proccode: string, names: string[], kinds: string[], argumentids: string[], warp: boolean, definitionId: string}>}
 */
export const proceduresOf = blocks => {
    const out = [];
    for (const [id, block] of Object.entries(blocks || {})) {
        if (Array.isArray(block) || block.opcode !== 'procedures_prototype' || !block.mutation) continue;
        const m = block.mutation;
        out.push({
            proccode: m.proccode,
            names: parseJson(m.argumentnames, []),
            kinds: procKinds(m.proccode),
            argumentids: parseJson(m.argumentids, []),
            warp: m.warp === true || m.warp === 'true',
            definitionId: block.parent || id
        });
    }
    return out;
};

/**
 * Calls to custom blocks that are not defined in the target (Scratch shows them broken).
 * @returns {Array<{proccode: string, callId: string}>}
 */
export const brokenCalls = blocks => {
    const defined = new Set(proceduresOf(blocks).map(p => p.proccode));
    const out = [];
    for (const [id, block] of Object.entries(blocks || {})) {
        if (Array.isArray(block) || block.opcode !== 'procedures_call' || !block.mutation) continue;
        if (!defined.has(block.mutation.proccode)) out.push({proccode: block.mutation.proccode, callId: id});
    }
    return out;
};

/** The top block id of the script holding a block. */
export const scriptOf = (blocks, id) => {
    let current = id;
    let guard = 0;
    while (blocks[current] && blocks[current].parent && guard++ < 10000) current = blocks[current].parent;
    return current;
};
