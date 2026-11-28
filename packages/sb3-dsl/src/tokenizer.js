/**
 * Splits one DSL line into words and argument groups.
 *
 *   (…)  round argument: number, reporter, or dropdown "(edge v)"
 *   […]  square argument: text, or dropdown "[score v]". Use \] and \\ inside text.
 *   <…>  boolean argument. A "<" or ">" with a space after/before it is the less/greater operator.
 *
 * Token: {type: 'word', value} | {type: 'group', bracket, content, dropdown, value}
 */

export class DslSyntaxError extends Error {}

const isSpace = ch => ch === ' ' || ch === '\t';

/** Reads a [...] text group starting at i (which points at '['). Returns [content, nextIndex]. */
const readSquare = (line, i) => {
    let out = '';
    let j = i + 1;
    while (j < line.length) {
        const ch = line[j];
        if (ch === '\\' && j + 1 < line.length && (line[j + 1] === ']' || line[j + 1] === '\\')) {
            out += line[j + 1];
            j += 2;
            continue;
        }
        if (ch === ']') return [out, j + 1];
        out += ch;
        j++;
    }
    throw new DslSyntaxError('missing "]"');
};

/** Index just after the matching ")" for the "(" at i, skipping [...] text. */
const skipRound = (line, i) => {
    let depth = 0;
    let j = i;
    while (j < line.length) {
        const ch = line[j];
        if (ch === '[') {
            j = readSquare(line, j)[1];
            continue;
        }
        if (ch === '(') depth++;
        if (ch === ')') {
            depth--;
            if (depth === 0) return j + 1;
        }
        j++;
    }
    throw new DslSyntaxError('missing ")"');
};

const opensAngle = (line, j) => line[j] === '<' && j + 1 < line.length && !isSpace(line[j + 1]) && line[j + 1] !== '=';
const closesAngle = (line, j) => line[j] === '>' && j > 0 && !isSpace(line[j - 1]);

/** Index just after the matching ">" for the "<" at i. */
const skipAngle = (line, i) => {
    let depth = 0;
    let j = i;
    while (j < line.length) {
        const ch = line[j];
        if (ch === '[') {
            j = readSquare(line, j)[1];
            continue;
        }
        if (ch === '(') {
            j = skipRound(line, j);
            continue;
        }
        if (opensAngle(line, j)) {
            depth++;
        } else if (closesAngle(line, j)) {
            depth--;
            if (depth === 0) return j + 1;
        }
        j++;
    }
    throw new DslSyntaxError('missing ">"');
};

const makeGroup = (bracket, content) => {
    const trimmed = content.trim();
    const dropdown = /(^|\s)v$/.test(trimmed) && bracket !== '<';
    return {
        type: 'group',
        bracket,
        // Text in [...] keeps its spaces; other groups are trimmed.
        content: bracket === '[' ? content : trimmed,
        dropdown,
        value: dropdown ? trimmed.replace(/\s*v$/, '') : (bracket === '[' ? content : trimmed)
    };
};

/**
 * @param {string} line
 * @returns {Array<object>} tokens
 */
export const tokenize = line => {
    const tokens = [];
    let i = 0;
    while (i < line.length) {
        const ch = line[i];
        if (isSpace(ch)) {
            i++;
            continue;
        }
        if (ch === '[') {
            const [content, next] = readSquare(line, i);
            tokens.push(makeGroup('[', content));
            i = next;
            continue;
        }
        if (ch === '(') {
            const next = skipRound(line, i);
            tokens.push(makeGroup('(', line.slice(i + 1, next - 1)));
            i = next;
            continue;
        }
        if (opensAngle(line, i)) {
            const next = skipAngle(line, i);
            tokens.push(makeGroup('<', line.slice(i + 1, next - 1)));
            i = next;
            continue;
        }
        if (ch === ')' || ch === ']') {
            throw new DslSyntaxError(`unexpected "${ch}"`);
        }
        // A word runs until whitespace or the start of a group.
        let j = i;
        while (j < line.length && !isSpace(line[j]) && line[j] !== '[' && line[j] !== '(' &&
            !(j > i && opensAngle(line, j))) {
            j++;
        }
        const word = line.slice(i, j);
        // "?" is its own token so "mouse down?" and "mouse down ?" both work.
        const m = /^(.*?)(\?+)$/.exec(word);
        if (m && m[1]) {
            tokens.push({type: 'word', value: m[1]});
            tokens.push({type: 'word', value: '?'});
        } else {
            tokens.push({type: 'word', value: word});
        }
        i = j;
    }
    return tokens;
};
