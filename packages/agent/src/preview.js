/**
 * The project shown while the child decides about Devi's changes (ask mode):
 *  - new scripts are shown (the editor draws them faded);
 *  - a script that replaces an old one sits to the right of it; the old one stays where it was, marked
 *    "will be replaced" (the editor outlines it in red), with a label on each saying which is which;
 *  - a script that will be removed stays, marked "will be removed".
 * This project is only for looking (and the labels are not part of the result): accepting applies the real
 * draft, rejecting puts the old project back.
 */
import {cloneState} from './project-state.js';

// px between an old script and the new one that replaces it (room for the old script's comments, 240 px at +380)
const SIDE_BY_SIDE = 720;
let labelCount = 0;

const targetOf = (state, sprite) => state.json.targets.find(t => (sprite === 'Stage' ? t.isStage : !t.isStage && t.name === sprite));

/** Ids of a script's blocks (top block, next blocks, inputs, shadows). */
const treeIds = (blocks, rootId) => {
    const out = new Set();
    const stack = [rootId];
    while (stack.length) {
        const id = stack.pop();
        const b = blocks[id];
        if (typeof id !== 'string' || out.has(id) || !b || Array.isArray(b)) continue;
        out.add(id);
        if (b.next) stack.push(b.next);
        for (const input of Object.values(b.inputs || {})) {
            if (typeof input[1] === 'string') stack.push(input[1]);
            if (typeof input[2] === 'string') stack.push(input[2]);
        }
    }
    return out;
};

const label = (target, x, y, text) => {
    target.comments = target.comments || {};
    target.comments[`minidev-preview-${labelCount++}`] = {
        blockId: null, x, y: y - 96, width: 360, height: 80, minimized: false, text
    };
};

/** Copies an old script (and the comments on it) from `from` into `to`, at its old place. */
const copyScript = (from, to, topId) => {
    const ids = treeIds(from.blocks, topId);
    for (const id of ids) to.blocks[id] = JSON.parse(JSON.stringify(from.blocks[id]));
    for (const [cid, comment] of Object.entries(from.comments || {})) {
        if (comment.blockId && ids.has(comment.blockId)) {
            to.comments = to.comments || {};
            to.comments[cid] = {...comment};
        }
    }
};

/** Moves a script (and the comments on it) right by dx. */
const shiftScript = (target, topId, dx) => {
    const ids = treeIds(target.blocks, topId);
    target.blocks[topId].x = (target.blocks[topId].x || 0) + dx;
    for (const comment of Object.values(target.comments || {})) {
        if (comment.blockId && ids.has(comment.blockId) && typeof comment.x === 'number') comment.x += dx;
    }
};

/**
 * @param {{before: {json: object, assets: object}, draft: {json: object, assets: object},
 *   scriptLog: Array<{type: 'added'|'replaced'|'removed', sprite: string, ids?: string[], oldId?: string}>,
 *   texts?: {newScript: string, replacing: string, replaced: string, removed: string}}} options
 *   texts: label texts in the child's language
 * @returns {{state: {json: object, assets: object}, marks: Object<string, {added: string[], old: string[]}>,
 *   pairs: Array<{sprite: string, oldId: string, newIds: string[]}>, sprites: string[]}}
 *   marks: per sprite, top block ids of new scripts (to fade) and of old scripts (to outline)
 */
export const buildPreview = ({before, draft, scriptLog, texts = {}}) => {
    const t = {
        newScript: '✨ New script by Devi',
        replacing: '✨ New script by Devi: replaces the script on the left (outlined in red)',
        replaced: '🔁 This script will be REPLACED by the faded one on the right',
        removed: '🗑 This script will be REMOVED',
        ...texts
    };
    const state = cloneState(draft);
    const marks = {};
    const pairs = [];
    const mark = sprite => {
        marks[sprite] = marks[sprite] || {added: [], old: []};
        return marks[sprite];
    };
    // Scripts made earlier in the same turn are new, whatever happened to them next.
    const madeThisTurn = new Set();
    for (const entry of scriptLog) {
        const target = targetOf(state, entry.sprite);
        const old = targetOf(before, entry.sprite);
        if (!target) continue;
        const existing = (entry.ids || []).filter(id => target.blocks[id]);
        if (entry.type === 'added' || (entry.type === 'replaced' && (!old || !old.blocks[entry.oldId] || madeThisTurn.has(entry.oldId)))) {
            existing.forEach(id => madeThisTurn.add(id));
            mark(entry.sprite).added.push(...existing);
            for (const id of existing) label(target, target.blocks[id].x || 0, target.blocks[id].y || 0, t.newScript);
            continue;
        }
        if (entry.type === 'replaced') {
            copyScript(old, target, entry.oldId);
            mark(entry.sprite).old.push(entry.oldId);
            const top = old.blocks[entry.oldId];
            label(target, top.x || 0, top.y || 0, t.replaced);
            for (const id of existing) {
                shiftScript(target, id, SIDE_BY_SIDE);
                madeThisTurn.add(id);
                mark(entry.sprite).added.push(id);
                label(target, target.blocks[id].x, target.blocks[id].y || 0, t.replacing);
            }
            pairs.push({sprite: entry.sprite, oldId: entry.oldId, newIds: existing});
            continue;
        }
        if (entry.type === 'removed' && old && old.blocks[entry.oldId] && !madeThisTurn.has(entry.oldId)) {
            copyScript(old, target, entry.oldId);
            mark(entry.sprite).old.push(entry.oldId);
            label(target, old.blocks[entry.oldId].x || 0, old.blocks[entry.oldId].y || 0, t.removed);
        }
    }
    // A script added and later replaced in the same turn: keep only what is still there.
    for (const [sprite, m] of Object.entries(marks)) {
        const target = targetOf(state, sprite);
        m.added = [...new Set(m.added)].filter(id => target.blocks[id]);
    }
    return {state, marks, pairs, sprites: Object.keys(marks)};
};
