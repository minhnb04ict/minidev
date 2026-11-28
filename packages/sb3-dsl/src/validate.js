/**
 * Checks a whole project for things vanilla Scratch 3 cannot open or run.
 * Unlike the DSL whitelist (what the AI may write), this accepts every block vanilla Scratch has,
 * including ones the DSL does not write yet (custom blocks, music, video sensing...).
 */

// Extensions that ship with vanilla Scratch 3.
export const VANILLA_EXTENSIONS = new Set([
    'pen', 'music', 'videoSensing', 'faceSensing', 'text2speech', 'translate', 'makeymakey',
    'microbit', 'ev3', 'boost', 'wedo2', 'gdxfor'
]);

const CORE_PREFIXES = [
    'motion_', 'looks_', 'sound_', 'event_', 'control_', 'sensing_', 'operator_', 'data_',
    'procedures_', 'argument_', 'note', 'matrix'
];

const isVanillaOpcode = opcode => {
    if (CORE_PREFIXES.some(p => opcode.startsWith(p))) return true;
    const ext = opcode.split('_')[0];
    return VANILLA_EXTENSIONS.has(ext);
};

/**
 * @param {object} project project.json
 * @returns {{ok: boolean, issues: Array<{target: string, message: string}>}}
 */
export const validateProject = project => {
    const issues = [];
    for (const ext of project.extensions || []) {
        if (!VANILLA_EXTENSIONS.has(ext)) {
            issues.push({target: '', message: `extension "${ext}" does not exist in Scratch`});
        }
    }
    for (const target of project.targets || []) {
        const name = target.isStage ? 'Stage' : target.name;
        const bad = new Set();
        for (const block of Object.values(target.blocks || {})) {
            if (Array.isArray(block)) continue;
            if (!isVanillaOpcode(block.opcode)) bad.add(block.opcode);
            // TurboWarp's "custom reporters" (custom blocks that return a value) do not exist in Scratch.
            if (block.opcode === 'procedures_return') bad.add(block.opcode);
            if (block.mutation && block.mutation.return) bad.add(`${block.opcode} (returns a value)`);
        }
        for (const opcode of bad) {
            issues.push({target: name, message: `block "${opcode}" does not exist in Scratch`});
        }
    }
    return {ok: issues.length === 0, issues};
};
