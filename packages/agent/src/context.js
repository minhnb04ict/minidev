/**
 * What the model sees each turn, and keeping the conversation small enough.
 *
 * Each child message is sent as:
 *   <project> map of the project now </project>
 *   <child_changes> scripts the child added/changed/removed since the last AI turn </child_changes>
 *   <notes> project notes </notes>
 *   request
 * Older turns keep only the request text, so the map is never sent twice.
 */
import {projectMap, readScripts} from '@minidev/sb3-dsl';

const MAX_CHANGE_TEXT = 600;

export const describeChanges = diff => {
    if (!diff || diff.empty) return '';
    const lines = [];
    for (const name of diff.sprites.added) lines.push(`added sprite "${name}"`);
    for (const name of diff.sprites.removed) lines.push(`deleted sprite "${name}"`);
    for (const c of diff.costumes || []) {
        lines.push(c.change === 'shown' ? `${c.sprite} now shows "${c.name}"` : `${c.change} costume "${c.name}" in ${c.sprite}`);
    }
    for (const s of diff.scripts) {
        const text = s.text.length > MAX_CHANGE_TEXT ? `${s.text.slice(0, MAX_CHANGE_TEXT)}\n...` : s.text;
        lines.push(`${s.change} script id ${JSON.stringify(s.id)} in ${s.sprite}:\n${text}`);
    }
    return lines.join('\n\n');
};

const LANGUAGE_NAMES = {vi: 'Vietnamese', en: 'English'};

/**
 * @param {{json: object}} state the project now
 * @param {object|null} diff what the child changed since the last turn
 * @param {string} notes
 * @param {string} request what the child typed
 * @param {string} [language] 'vi' or 'en': a reminder of the answer language is added
 * @returns {string}
 */
const SCRIPTS_INLINE_LIMIT = 3000;

/** All scripts as text with their ids when they are short, else null (the model uses read_scripts). */
export const smallProjectScripts = json => {
    const parts = [];
    let size = 0;
    for (const target of json.targets) {
        const name = target.isStage ? 'Stage' : target.name;
        const scripts = readScripts(json, name);
        if (!scripts.length) continue;
        const text = scripts.map(sc => `[script id "${sc.id}"]\n${sc.text}`).join('\n\n');
        size += text.length;
        if (size > SCRIPTS_INLINE_LIMIT) return null;
        parts.push(`## ${name}\n${text}`);
    }
    return parts.length ? parts.join('\n\n') : null;
};

export const buildTurnMessage = (state, diff, notes, request, language) => {
    const parts = [`<project>\n${projectMap(state.json)}\n</project>`];
    // A small project's scripts come with the request, so the model need not spend a step reading them.
    const scripts = smallProjectScripts(state.json);
    if (scripts) parts.push(`<scripts>\n${scripts}\n</scripts>`);
    const changes = describeChanges(diff);
    if (changes) parts.push(`<child_changes>\nThe child changed these by hand since your last turn:\n${changes}\n</child_changes>`);
    if (notes) parts.push(`<notes>\n${notes}\n</notes>`);
    parts.push(request);
    // Some models drift to English after reading English tool results; remind them every turn.
    if (language && LANGUAGE_NAMES[language]) parts.push(`(Answer the child in ${LANGUAGE_NAMES[language]}.)`);
    return parts.join('\n\n');
};

/** Rough token count (about 4 characters per token; images about 1000 tokens). */
export const estimateTokens = messages => {
    let chars = 0;
    for (const m of messages) {
        if (m.role === 'user') {
            if (typeof m.content === 'string') chars += m.content.length;
            else for (const p of m.content) chars += p.type === 'image' ? 4000 : p.text.length;
        } else if (m.role === 'assistant') {
            chars += (m.text || '').length + JSON.stringify(m.toolCalls || []).length;
        } else {
            chars += JSON.stringify(m.results).length;
        }
    }
    return Math.ceil(chars / 4);
};

/** Index of the first message of each turn (a user message with meta.turn). */
const turnStarts = messages => messages.map((m, i) => (m.role === 'user' && m.meta && m.meta.turn ? i : -1)).filter(i => i >= 0);

/**
 * Shrinks old turns: user messages keep only the request, long tool results become a short note,
 * provider data (thought signatures) is dropped, images are removed.
 * The last `keepTurns` turns are left as they are.
 * @returns {object[]} new message list
 */
export const shrinkOldTurns = (messages, keepTurns = 2) => {
    const starts = turnStarts(messages);
    const cut = starts.length > keepTurns ? starts[starts.length - keepTurns] : 0;
    return messages.map((m, i) => {
        if (i >= cut) return m;
        if (m.role === 'user') return m.meta && m.meta.request !== undefined ? {...m, content: m.meta.request} : m;
        if (m.role === 'assistant') {
            const {providerData, ...rest} = m;
            return rest;
        }
        return {
            ...m,
            results: m.results.map(r => {
                const text = typeof r.content === 'string' ? r.content : JSON.stringify(r.content);
                return text.length > 300 ? {...r, content: {omitted: 'old result removed to save space; read again if needed'}} : r;
            })
        };
    });
};

/**
 * Replaces everything before the last `keepTurns` turns with a summary message.
 * @param {object[]} messages
 * @param {(oldMessages: object[]) => Promise<string>} summarize
 */
export const summarizeOldTurns = async (messages, summarize, keepTurns = 2) => {
    const starts = turnStarts(messages);
    if (starts.length <= keepTurns) return messages;
    const cut = starts[starts.length - keepTurns];
    const summary = await summarize(messages.slice(0, cut));
    return [
        {role: 'user', content: `Summary of our earlier conversation:\n${summary}`, meta: {summary: true}},
        {role: 'assistant', text: 'OK, I remember.', toolCalls: []},
        ...messages.slice(cut)
    ];
};

/** Plain-text transcript of messages, for the summarizer. */
export const transcript = messages => messages.map(m => {
    if (m.role === 'user') return `Child: ${typeof m.content === 'string' ? m.content : m.content.filter(p => p.type === 'text').map(p => p.text).join(' ')}`;
    if (m.role === 'assistant') {
        const calls = (m.toolCalls || []).map(c => `[${c.name}]`).join(' ');
        return `Assistant: ${m.text || ''} ${calls}`.trim();
    }
    return `Tools: ${m.results.map(r => `${r.name} ${r.isError ? 'failed' : 'ok'}`).join(', ')}`;
}).join('\n');
