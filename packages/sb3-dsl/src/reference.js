/**
 * A compact list of every block the DSL accepts, for an AI system prompt.
 */
import {BLOCKS} from './catalog.js';

const CATEGORY_NAMES = {
    motion: 'Motion', looks: 'Looks', sound: 'Sound', event: 'Events', control: 'Control',
    sensing: 'Sensing', operator: 'Operators', data: 'Variables and lists', pen: 'Pen (extension)'
};

const showArg = (spec, name) => {
    switch (spec.kind) {
    case 'boolean': return '<>';
    case 'substack': return '';
    case 'menu': return `(${spec.default === undefined ? name.toLowerCase() : spec.default} v)`
        .replace('_random_', 'random position').replace('_mouse_', 'mouse-pointer')
        .replace('_myself_', 'myself').replace('_stage_', 'Stage').replace('_edge_', 'edge');
    case 'field': return `[${spec.default === undefined ? name.toLowerCase() : String(spec.default).toLowerCase()} v]`;
    case 'variable': return '[my variable v]';
    case 'list': return '[my list v]';
    case 'broadcast': return '(message1 v)';
    case 'broadcastField': return '[message1 v]';
    case 'text': return `[${spec.default}]`;
    case 'color': return `[${spec.default}]`;
    default: return `(${spec.default})`;
    }
};

const showBlock = block => {
    const body = block.text[0]
        .split(/\s+/)
        .map(part => {
            const m = /^%([A-Z][A-Z0-9_]*)$/.exec(part);
            return m ? showArg(block.args[m[1]], m[1]) : part;
        })
        .join(' ')
        .replace(/ \?/g, '?');
    if (block.shape === 'reporter') return `(${body})`;
    if (block.shape === 'boolean') return `<${body}>`;
    if (block.shape === 'c' || block.shape === 'c-cap') return `${body}\n  ...\nend`;
    return body;
};

/** @returns {string} Markdown-ish reference grouped by category. */
export const blockReference = () => {
    const groups = new Map();
    for (const block of BLOCKS) {
        if (block.internal) continue;
        const category = block.opcode.split('_')[0];
        if (!groups.has(category)) groups.set(category, []);
        groups.get(category).push(showBlock(block));
    }
    const out = [];
    for (const [category, lines] of groups) {
        out.push(`## ${CATEGORY_NAMES[category] || category}`);
        out.push(...lines);
        if (category === 'control') out.push('if <> then\n  ...\nelse\n  ...\nend');
        out.push('');
    }
    return out.join('\n');
};
