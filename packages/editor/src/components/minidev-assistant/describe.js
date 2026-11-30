// Turns agent events, errors and change lists into short texts for children.
import messages from './messages';

const ERROR_MESSAGES = {
    auth: messages.errorAuth,
    quota: messages.errorQuota,
    rate_limit: messages.errorRateLimit,
    network: messages.errorNetwork,
    timeout: messages.errorTimeout,
    blocked: messages.errorBlocked,
    server: messages.errorServer
};

export const describeError = (intl, error) => {
    if (error && error.code === 'not_found' && error.model) {
        return intl.formatMessage(messages.errorModel, {model: error.model});
    }
    const known = error && ERROR_MESSAGES[error.code];
    if (known) return intl.formatMessage(known);
    return intl.formatMessage(messages.errorOther, {message: (error && error.message) || String(error)});
};

/** Activity line for a tool call, or null for tools the child does not need to see. */
const stageName = intl => (intl.locale && intl.locale.startsWith('vi') ? 'Sân khấu' : 'Stage');

export const describeTool = (intl, name, args = {}) => {
    const sprite = args.sprite === 'Stage' ? stageName(intl) : (args.sprite || '');
    switch (name) {
    case 'get_project_map': return intl.formatMessage(messages.toolMap);
    case 'read_scripts': return intl.formatMessage(messages.toolRead, {sprite});
    case 'find_references': return intl.formatMessage(messages.toolFind, {name: args.name || ''});
    case 'add_scripts': return intl.formatMessage(messages.toolAdd, {sprite});
    case 'replace_script': return intl.formatMessage(messages.toolReplace, {sprite});
    case 'delete_script': return intl.formatMessage(messages.toolDelete, {sprite});
    case 'create_sprite': return intl.formatMessage(messages.toolSprite, {name: args.name || ''});
    case 'add_costume': return intl.formatMessage(messages.toolCostume, {name: args.name || ''});
    case 'run_project': return intl.formatMessage(messages.toolRun);
    case 'save_project_notes': return intl.formatMessage(messages.toolNotes);
    default: return null;
    }
};

/**
 * One line per kind of change, from diffProjects(); scriptLog (from the agent) tells which new scripts
 * replace old ones, so they read "replaced" instead of "added" + "removed".
 */
export const describeChanges = (intl, changes, scriptLog = []) => {
    if (!changes) return [];
    const lines = [];
    const replacedOld = new Set(scriptLog.filter(e => e.type === 'replaced').map(e => e.oldId));
    const replacingNew = new Set(scriptLog.filter(e => e.type === 'replaced').flatMap(e => e.ids || []));
    const replacedPerSprite = new Map();
    for (const e of scriptLog) {
        if (e.type === 'replaced' && changes.scripts.some(s => s.id === e.oldId && s.change === 'removed')) {
            replacedPerSprite.set(e.sprite, (replacedPerSprite.get(e.sprite) || 0) + 1);
        }
    }
    for (const name of changes.sprites.added) lines.push(intl.formatMessage(messages.changeSprite, {name}));
    for (const name of changes.sprites.removed) lines.push(intl.formatMessage(messages.changeRemovedSprite, {name}));
    const counts = new Map();
    for (const [sprite, count] of replacedPerSprite) {
        lines.push(intl.formatMessage(messages.changeReplaced, {count, sprite: sprite === 'Stage' ? stageName(intl) : sprite}));
    }
    for (const s of changes.scripts) {
        if ((s.change === 'removed' && replacedOld.has(s.id)) || (s.change === 'added' && replacingNew.has(s.id))) continue;
        const key = `${s.change}|${s.sprite}`;
        counts.set(key, (counts.get(key) || 0) + 1);
    }
    const kinds = {added: messages.changeAdded, changed: messages.changeChanged, removed: messages.changeRemoved};
    for (const [key, count] of counts) {
        const [change, sprite] = key.split('|');
        lines.push(intl.formatMessage(kinds[change], {count, sprite: sprite === 'Stage' ? stageName(intl) : sprite}));
    }
    for (const c of changes.costumes || []) {
        const stage = c.sprite === 'Stage';
        if (c.change === 'added') {
            lines.push(intl.formatMessage(stage ? messages.changeBackdrop : messages.changeCostume, {name: c.name, sprite: c.sprite}));
        } else if (c.change === 'removed') {
            lines.push(intl.formatMessage(messages.changeCostumeRemoved, {name: c.name, sprite: stage ? stageName(intl) : c.sprite}));
        } else if (stage) {
            lines.push(intl.formatMessage(messages.changeBackdropShown, {name: c.name}));
        }
    }
    if (!lines.length) lines.push(intl.formatMessage(messages.changeOther));
    return lines;
};

/** The sprite to show after changes are applied (the first one that changed). */
export const firstChangedSprite = changes => {
    if (!changes) return null;
    if (changes.sprites.added.length) return changes.sprites.added[0];
    const costume = (changes.costumes || []).find(c => c.change === 'added');
    if (costume && !changes.scripts.length) return costume.sprite;
    const script = changes.scripts.find(s => s.change !== 'removed') || changes.scripts[0];
    return script ? script.sprite : null;
};
