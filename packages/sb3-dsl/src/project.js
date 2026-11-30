/**
 * Helpers that work on a whole project.json (the .sb3 format): read a target's scripts as text,
 * and write DSL scripts back into a target. All functions return new objects; inputs are not changed.
 */
import {compile} from './compiler.js';
import {decompile} from './decompiler.js';
import {brokenCalls, proceduresOf, scriptOf} from './procedures.js';
import {checkProject} from './analysis.js';

const clone = value => JSON.parse(JSON.stringify(value));

const findTarget = (project, targetName) => {
    const target = project.targets.find(t => (targetName === 'Stage' ? t.isStage : !t.isStage && t.name === targetName));
    if (!target) {
        const names = project.targets.map(t => (t.isStage ? 'Stage' : t.name));
        throw new Error(`no sprite named "${targetName}". Sprites: ${names.join(', ')}`);
    }
    return target;
};

const entries = (obj, local) => Object.entries(obj || {}).map(([id, value]) => ({id, name: value[0], local}));

/**
 * Facts the compiler needs about one target of a project.
 * @param {object} project project.json
 * @param {string} targetName Sprite name, or "Stage".
 * @returns {import('./compiler.js').CompileContext}
 */
export const contextFromProject = (project, targetName) => {
    const target = findTarget(project, targetName);
    const stage = project.targets.find(t => t.isStage);
    const isStage = !!target.isStage;
    return {
        isStage,
        targetName,
        sprites: project.targets.filter(t => !t.isStage && t !== target).map(t => t.name),
        costumes: (target.costumes || []).map(c => c.name),
        sounds: (target.sounds || []).map(s => s.name),
        backdrops: (stage.costumes || []).map(c => c.name),
        variables: [...entries(stage.variables, false), ...(isStage ? [] : entries(target.variables, true))],
        lists: [...entries(stage.lists, false), ...(isStage ? [] : entries(target.lists, true))],
        broadcasts: Object.entries(stage.broadcasts || {}).map(([id, name]) => ({id, name})),
        procedures: proceduresOf(target.blocks)
    };
};

/**
 * The target's scripts as DSL text.
 * @returns {Array<{id: string, text: string, x: number, y: number, supported: boolean}>}
 */
export const readScripts = (project, targetName) => {
    const target = findTarget(project, targetName);
    return decompile(target.blocks || {}, target.comments || {});
};

/** Removes blocks and the comments attached to them. */
const removeTree = (target, rootId) => {
    const ids = collectTree(target.blocks, rootId);
    for (const id of ids) delete target.blocks[id];
    for (const [commentId, comment] of Object.entries(target.comments || {})) {
        if (comment.blockId && ids.has(comment.blockId)) delete target.comments[commentId];
    }
};

/** Ids of a block and everything attached to it (next blocks, inputs, shadows). */
const collectTree = (blocks, rootId, out = new Set()) => {
    const stack = [rootId];
    while (stack.length) {
        const id = stack.pop();
        if (typeof id !== 'string' || out.has(id) || !blocks[id]) continue;
        out.add(id);
        const block = blocks[id];
        if (Array.isArray(block)) continue;
        if (block.next) stack.push(block.next);
        for (const input of Object.values(block.inputs || {})) {
            if (typeof input[1] === 'string') stack.push(input[1]);
            if (typeof input[2] === 'string') stack.push(input[2]);
        }
    }
    return out;
};

const lowestY = blocks => Object.values(blocks).reduce((max, b) => (
    !Array.isArray(b) && b.topLevel ? Math.max(max, (b.y || 0) + 200) : max
), 0);

/**
 * Writes DSL scripts into a target.
 * @param {object} project project.json
 * @param {string} targetName Sprite name, or "Stage".
 * @param {string} text DSL scripts.
 * @param {{mode?: 'append'|'replace-all'|'replace', scriptId?: string, idGenerator?: () => string}} [options]
 *   append: add the scripts below the existing ones (default).
 *   replace-all: remove every existing script of the target first.
 *   replace: replace the script whose top block id is scriptId.
 * @returns {{ok: boolean, errors: Array, warnings: Array, project: object|null, topLevelIds: string[], created: object}}
 *   project is null when there are errors; the input project is never changed.
 */
export const writeScripts = (project, targetName, text, options = {}) => {
    const mode = options.mode || 'append';
    const next = clone(project);
    const target = findTarget(next, targetName);
    const stage = next.targets.find(t => t.isStage);
    target.blocks = target.blocks || {};

    let position = {x: 0, y: lowestY(target.blocks)};
    // Custom blocks being rewritten keep their input ids, so calls in other scripts still fit.
    let reuseProcedures = [];
    if (mode === 'replace-all') {
        reuseProcedures = proceduresOf(target.blocks);
        target.blocks = {};
        // Comments on blocks go with them; free comments (notes) stay.
        for (const [commentId, comment] of Object.entries(target.comments || {})) {
            if (comment.blockId) delete target.comments[commentId];
        }
        position = {x: 0, y: 0};
    } else if (mode === 'replace') {
        const old = target.blocks[options.scriptId];
        if (!old || Array.isArray(old) || !old.topLevel) {
            return {ok: false, errors: [{line: 0, message: `no script with id "${options.scriptId}"`}], warnings: [], project: null, topLevelIds: [], created: {}};
        }
        position = {x: old.x || 0, y: old.y || 0};
        const tree = collectTree(target.blocks, options.scriptId);
        reuseProcedures = proceduresOf(target.blocks).filter(p => tree.has(p.definitionId));
        removeTree(target, options.scriptId);
    }

    const result = compile(text, contextFromProject(next, targetName), {...position, idGenerator: options.idGenerator, reuseProcedures});
    if (!result.ok) {
        return {ok: false, errors: result.errors, warnings: result.warnings, project: null, topLevelIds: [], created: result.created};
    }
    Object.assign(target.blocks, result.blocks);
    target.comments = {...(target.comments || {}), ...result.comments};
    stage.variables = stage.variables || {};
    stage.lists = stage.lists || {};
    stage.broadcasts = stage.broadcasts || {};
    for (const v of result.created.variables) stage.variables[v.id] = [v.name, 0];
    for (const l of result.created.lists) stage.lists[l.id] = [l.name, []];
    for (const b of result.created.broadcasts) stage.broadcasts[b.id] = b.name;
    next.extensions = [...new Set([...(next.extensions || []), ...result.extensions])];
    // New likely mistakes only (not ones the project already had). Calls left without a definition (a custom
    // block was renamed) come first: they must be fixed in the same turn.
    const had = new Set(checkProject(project));
    const broken = brokenCalls(target.blocks);
    const warnings = [
        ...(broken.length ? [brokenMessage(target.blocks, broken)] : []),
        ...result.warnings,
        ...checkProject(next).filter(w => !had.has(w) && !/no longer defined/.test(w)).map(message => ({line: 0, message}))
    ];
    return {ok: true, errors: [], warnings, project: next, topLevelIds: result.topLevelIds, created: result.created};
};

const brokenMessage = (blocks, broken) => {
    const names = [...new Set(broken.map(b => `"${b.proccode.replace(/%[sbn]/g, '()')}"`))].join(', ');
    const scripts = [...new Set(broken.map(b => scriptOf(blocks, b.callId)))].map(id => `"${id}"`).join(', ');
    return {line: 0, message: `FIX NOW: scripts ${scripts} still use the custom block ${names}, which is no longer defined. ` +
        'Change those scripts to the new name and inputs in this turn (or keep the old name).'};
};

/** Removes one script (by its top block id) from a target. */
export const deleteScript = (project, targetName, scriptId) => {
    const next = clone(project);
    const target = findTarget(next, targetName);
    if (!target.blocks || !target.blocks[scriptId]) throw new Error(`no script with id "${scriptId}"`);
    removeTree(target, scriptId);
    const broken = brokenCalls(target.blocks);
    if (broken.length) throw new Error(brokenMessage(target.blocks, broken).message.replace('FIX NOW: ', '').replace('which is no longer defined. Change those scripts to the new name and inputs in this turn (or keep the old name).', 'which this script defines: delete or change those scripts first.'));
    return next;
};
