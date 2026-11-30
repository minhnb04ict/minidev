/**
 * DSL text -> AST.
 *
 * Script syntax (one block per line, indentation optional):
 *   when flag clicked
 *   forever
 *     if <touching (edge v)?> then
 *       turn right (15) degrees
 *     else
 *       move (10) steps
 *     end
 *   end
 *
 * A blank line or a hat block starts a new script. "//" starts a comment line.
 * Custom blocks: "define jump (height) <fast>" starts a definition; "jump (10) <>" calls it (procedures.js).
 *
 * AST:
 *   Script: {line, nodes: Node[]}
 *   Node:   {opcode, line, args: {NAME: Arg}, mutation?}
 *   Arg:    {type: 'literal', value} | {type: 'menu', value} | {type: 'field', value}
 *         | {type: 'block', node} | {type: 'name', name} | {type: 'empty'}
 *         | {type: 'substack', nodes} | {type: 'param', name, boolean}  (an input of a custom block)
 *   Custom blocks: {opcode: 'procedures_definition', proc} and {opcode: 'procedures_call', proc, args: {ARG0, ARG1...}}
 *   where proc = {proccode, names, kinds, warp, argumentids?}
 */
import {TEMPLATE_INDEX, BLOCKS_BY_OPCODE, BLOCKS, templateKey, parseTemplate} from './catalog.js';
import {tokenize, DslSyntaxError} from './tokenizer.js';
import {parseDefine, procKey, procText} from './procedures.js';

const NUMBER_KINDS = new Set(['number', 'positive', 'whole', 'integer', 'angle']);
const SLOT_KINDS = new Set([...NUMBER_KINDS, 'text', 'color']);
const isNumeric = s => /^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s.trim());

export class ParseError extends Error {
    constructor (message, line) {
        super(message);
        this.line = line;
    }
}

/** Rejection of one catalog candidate (another candidate with the same words may still fit). */
class Mismatch extends Error {}

const tokenKey = tokens => templateKey(tokens.map(t => (t.type === 'word' ? t.value.toLowerCase() : {arg: true})));

/**
 * AI models often write "(0 - (height))" or "set [x v] to 5": bare numbers where Scratch has a slot.
 * Used only when the line matches no block as written ("days since 2000" keeps its word).
 */
const numbersAsGroups = tokens => tokens.map(t => (t.type === 'word' && isNumeric(t.value) ?
    {type: 'group', bracket: '(', content: t.value, dropdown: false, value: t.value} : t));

/** Index candidates for tokens, trying bare numbers as (number) slots when nothing matches as written. */
const lookup = tokens => {
    const exact = TEMPLATE_INDEX.get(tokenKey(tokens));
    if (exact) return {candidates: exact, tokens};
    const loose = numbersAsGroups(tokens);
    return {candidates: TEMPLATE_INDEX.get(tokenKey(loose)) || [], tokens: loose};
};

/** Text of a token as it was written. */
const tokenText = t => {
    if (t.type === 'word') return t.value;
    if (t.bracket === '[') return `[${t.content.replace(/\\/g, '\\\\').replace(/]/g, '\\]')}${t.dropdown ? '' : ''}]`;
    return t.bracket === '<' ? `<${t.content}>` : `(${t.content})`;
};

/** "(-1*(x))" -> "(-1 * (x))": operators glued to their numbers or brackets. */
const spaceOperators = content => content
    .replace(/([0-9a-zA-Z)\]])([*/+])/g, '$1 $2')
    .replace(/([*/+])([0-9a-zA-Z(\[-])/g, '$1 $2')
    .replace(/([0-9)])-(\()/g, '$1 - $2');

/** Outermost "(...)" groups of a text, with nesting: [{start, end, inner}]. */
const topLevelGroups = text => {
    const groups = [];
    let depth = 0;
    let start = -1;
    for (let i = 0; i < text.length; i++) {
        if (text[i] === '(') {
            if (depth === 0) start = i;
            depth++;
        } else if (text[i] === ')' && depth > 0) {
            depth--;
            if (depth === 0) groups.push({start, end: i + 1, inner: text.slice(start + 1, i)});
        }
    }
    return groups;
};

/** Reporters without inputs ("answer", "timer", "x position"...), as written in the DSL. */
const PLAIN_REPORTERS = new Set(BLOCKS.filter(b => !b.internal && (b.shape === 'reporter') &&
    !Object.keys(b.args).length).flatMap(b => b.text.map(t => t.toLowerCase())));

const OPERATOR_WORDS = new Set(['+', '-', '*', '/', 'mod', '=', 'and', 'or']);
/** "change y by (-1) * (height)": an expression that needs its own brackets. */
const bracketHint = tokens => (tokens.some((t, i) => t.type === 'word' && OPERATOR_WORDS.has(t.value.toLowerCase()) &&
    i > 0 && tokens[i - 1].type === 'group' && tokens[i + 1] && tokens[i + 1].type === 'group') ?
    ' Put an expression in its own brackets, with every number in brackets too: change y by ((-1) * (height)).' : '');

const formatTemplate = template => template.replace(/%[A-Z0-9_]+/g, '()').replace(/ \?/g, '?');

/** Up to 3 catalog templates sharing the most words with the line, for error messages. */
const suggest = (tokens, shapes) => {
    const words = new Set(tokens.filter(t => t.type === 'word').map(t => t.value.toLowerCase()));
    if (words.size === 0) return [];
    const scored = [];
    for (const block of BLOCKS) {
        if (block.internal || !shapes.includes(block.shape)) continue;
        const template = block.text[0];
        const parts = parseTemplate(template).filter(p => typeof p === 'string');
        const score = parts.filter(p => words.has(p)).length;
        if (score > 0) scored.push([score, formatTemplate(template)]);
    }
    scored.sort((a, b) => b[0] - a[0]);
    return scored.slice(0, 3).map(s => s[1]);
};

const unknownBlockMessage = (what, source, tokens, shapes) => {
    const ideas = suggest(tokens, shapes);
    return `unknown ${what} "${source}"` + (ideas.length ? `. Did you mean: ${ideas.map(i => `"${i}"`).join(', ')}?` : '');
};

const matchField = (spec, value) => {
    const lower = value.toLowerCase();
    if (spec.aliases && spec.aliases[lower]) return spec.aliases[lower];
    const option = spec.options.find(o => o.toLowerCase() === lower);
    if (option) return option;
    if (spec.refs && spec.refs.length) return value; // checked against the project by the compiler
    throw new Mismatch(`"${value}" is not a valid option. Options: ${spec.options.join(', ')}`);
};

const procShown = proc => procText(proc.proccode, (kind, i) => (kind === 'b' ? `<${proc.names[i] || ''}>` : `(${proc.names[i] || ''})`));

class Parser {
    /**
     * @param {number} line
     * @param {{procs?: Map<string, object>, params?: Map<string, string>}} [scope]
     *   procs: custom blocks by key; params: inputs of the definition being written (name -> 's' | 'b')
     */
    constructor (line, scope = {}) {
        this.line = line;
        this.procs = scope.procs || new Map();
        this.params = scope.params || null;
        // Variable and list names (the project's and those this text creates), to spot "[Hi (score)]".
        this.names = scope.names || new Set();
        // Slips fixed on the fly (missing "then", "-(x)"...): reported as warnings with fixed: true.
        this.repairs = [];
    }

    /** An input of the custom block being defined, used as a reporter: (size) or <fast>. */
    param (content) {
        const name = content.trim();
        if (!this.params || !this.params.has(name)) return null;
        return {type: 'param', name, boolean: this.params.get(name) === 'b'};
    }

    /** Parses the inside of a (...) or <...> group as a reporter or boolean block. */
    expression (content, expect) {
        let tokens;
        try {
            tokens = tokenize(content);
        } catch (e) {
            throw new ParseError(e.message, this.line);
        }
        // "((score))": one pair of brackets too many.
        if (tokens.length === 1 && tokens[0].type === 'group' && tokens[0].bracket === '(' && !tokens[0].dropdown && tokens[0].content) {
            this.repairs.push(`extra brackets "((${tokens[0].content}))" were removed`);
            return this.expression(tokens[0].content, expect);
        }
        const param = this.param(content);
        if (param) {
            if (expect === 'boolean' && !param.boolean) {
                throw new ParseError(`"${param.name}" is a number/text input; only a <boolean> input fits a <...> slot`, this.line);
            }
            return param;
        }
        // "-(height)" or "- (height)": Scratch has no minus sign block; it is (0) - (height).
        if (expect !== 'boolean' && tokens.length === 2 && tokens[0].type === 'word' && tokens[0].value === '-' &&
            tokens[1].type === 'group' && tokens[1].bracket === '(') {
            this.repairs.push(`"(${content})" was read as "((0) - (${tokens[1].content}))"`);
            return this.expression(`(0) - (${tokens[1].content})`, expect);
        }
        const shapes = expect === 'boolean' ? ['boolean'] : ['reporter', 'boolean'];
        const found = lookup(tokens);
        const candidates = found.candidates.filter(c => shapes.includes(c.block.shape));
        if (candidates.length) return {type: 'block', node: this.build(candidates, found.tokens, content)};
        if (expect !== 'boolean' && tokens.length > 0 && tokens.every(t => t.type === 'word')) {
            // A variable or list, resolved by the compiler.
            return {type: 'name', name: content.trim()};
        }
        const what = expect === 'boolean' ? 'boolean block' : 'reporter block';
        const spaced = spaceOperators(content);
        if (spaced !== content) {
            try {
                const result = this.expression(spaced, expect);
                this.repairs.push(`"(${content})" was read as "(${spaced})"`);
                return result;
            } catch (e) { /* not that either: report the original */ }
        }
        throw new ParseError(unknownBlockMessage(what, content, tokens, shapes) + bracketHint(tokens), this.line);
    }

    arg (spec, token) {
        const {kind} = spec;
        if (SLOT_KINDS.has(kind)) {
            if (token.bracket === '<') {
                return token.content ? this.expression(token.content, 'boolean') : {type: 'empty'};
            }
            if (token.dropdown) {
                // "[score v]" in a number/text slot: the variable (or list) was meant (the compiler checks the name).
                // Only when no block fits strictly, so look-alike blocks are still told apart.
                if (this.lenient) return {type: 'name', name: token.value, dropdown: true};
                throw new Mismatch(`a dropdown "${token.content}" can't go in a ${kind} slot`);
            }
            if (token.bracket === '[') return this.textWithReporters(token.value, kind) || {type: 'literal', value: token.value};
            const content = token.content;
            if (content === '') return {type: 'literal', value: ''};
            if (isNumeric(content)) return {type: 'literal', value: content.trim()};
            if (kind === 'color' && /^#[0-9a-f]{6}$/i.test(content)) return {type: 'literal', value: content};
            return this.expression(content, 'reporter');
        }
        if (kind === 'boolean') {
            if (token.bracket !== '<') throw new Mismatch('expected a boolean <...>');
            return token.content ? this.expression(token.content, 'boolean') : {type: 'empty'};
        }
        if (kind === 'menu' || kind === 'broadcast') {
            if (token.bracket === '<') return this.expression(token.content, 'boolean');
            if (!token.dropdown && token.bracket === '(' && this.param(token.content)) return this.param(token.content);
            if (token.dropdown || token.bracket === '[') return {type: 'menu', value: token.value};
            if (token.content === '') return {type: 'empty'};
            return this.expression(token.content, 'reporter');
        }
        if (kind === 'field' || kind === 'variable' || kind === 'list' || kind === 'broadcastField') {
            if (token.bracket === '<') throw new Mismatch('expected a dropdown [... v]');
            if (kind === 'list' && !token.dropdown) {
                throw new Mismatch('expected a list dropdown [list v]');
            }
            if (kind === 'field') return {type: 'field', value: matchField(spec, token.value)};
            return {type: 'field', value: token.value};
        }
        throw new Mismatch(`unsupported argument kind ${kind}`);
    }

    /**
     * "[Hello (answer)!]": a reporter or variable written inside text, which Scratch would say word for word.
     * Rewritten as (join [Hello ] (join (answer) [!])). Only for names that really are a variable, an input
     * of the custom block or a reporter without inputs, so "[Hi (friend)]" stays text.
     */
    textWithReporters (value, kind) {
        if (kind !== 'text' || !/\(.+\)/.test(value)) return null;
        const parts = [];
        let last = 0;
        let found = false;
        for (const group of topLevelGroups(value)) {
            const name = group.inner.trim();
            let known = this.names.has(name) || (this.params && this.params.has(name)) || PLAIN_REPORTERS.has(name.toLowerCase());
            if (!known && /[()<[]/.test(name)) {
                // A reporter block with inputs, like (pick random (1) to (6)): only if it really is one.
                try {
                    known = new Parser(this.line, {procs: this.procs, params: this.params, names: this.names})
                        .expression(name, 'reporter').type === 'block';
                } catch (e) {
                    known = false;
                }
            }
            if (!known) continue;
            found = true;
            if (group.start > last) parts.push({text: value.slice(last, group.start)});
            parts.push({reporter: name});
            last = group.end;
        }
        if (!found) return null;
        if (last < value.length) parts.push({text: value.slice(last)});
        const show = p => (p.reporter ? `(${p.reporter})` : `[${p.text.replace(/\\/g, '\\\\').replace(/]/g, '\\]')}]`);
        const join = list => (list.length === 1 ? show(list[0]) : `(join ${show(list[0])} ${join(list.slice(1))})`);
        const rewritten = join(parts);
        this.repairs.push(`"[${value}]" would be said word for word; it was read as ${rewritten}`);
        return this.expression(rewritten.replace(/^\((.*)\)$/s, '$1'), 'reporter');
    }

    /** Builds a node from the first candidate whose arguments fit. */
    build (candidates, tokens, source) {
        try {
            return this.buildStrict(candidates, tokens, source);
        } catch (e) {
            if (!(e instanceof ParseError) || this.lenient) throw e;
            this.lenient = true;
            try {
                return this.buildStrict(candidates, tokens, source);
            } catch (e2) {
                throw e; // the strict error explains it better
            } finally {
                this.lenient = false;
            }
        }
    }

    buildStrict (candidates, tokens, source) {
        let firstError = null;
        for (const {block, parts} of candidates) {
            try {
                const args = {};
                parts.forEach((part, i) => {
                    if (typeof part === 'string') return;
                    const token = tokens[i];
                    if (token.type !== 'group') throw new Mismatch(`expected an argument for ${part.arg}`);
                    args[part.arg] = this.arg(block.args[part.arg], token);
                });
                const node = {opcode: block.opcode, line: this.line, args};
                if (block.opcode === 'control_stop') {
                    const hasNext = args.STOP_OPTION.value === 'other scripts in sprite';
                    node.mutation = {tagName: 'mutation', children: [], hasnext: hasNext ? 'true' : 'false'};
                }
                return node;
            } catch (e) {
                if (!(e instanceof Mismatch)) throw e;
                firstError = firstError || e;
            }
        }
        throw new ParseError(`in "${source}": ${firstError.message}`, this.line);
    }

    statement (text) {
        let tokens;
        try {
            tokens = tokenize(text);
        } catch (e) {
            if (e instanceof DslSyntaxError) throw new ParseError(e.message, this.line);
            throw e;
        }
        const statementShapes = ['hat', 'stack', 'cap', 'c', 'c-cap'];
        const key = tokenKey(tokens);
        const found = lookup(tokens);
        const all = found.candidates;
        const candidates = all.filter(c => statementShapes.includes(c.block.shape));
        if (!candidates.length && /^if\s/i.test(text) && !/\sthen$/i.test(text)) {
            // "if <...>" without "then": the most common slip of AI models.
            const fixed = this.statement(`${text} then`);
            this.repairs.push(`added the missing "then": "${text} then"`);
            return fixed;
        }
        if (!candidates.length) {
            if (this.procs.has(key)) return this.call(this.procs.get(key), tokens, text);
            const looseKey = tokenKey(numbersAsGroups(tokens));
            if (this.procs.has(looseKey)) return this.call(this.procs.get(looseKey), numbersAsGroups(tokens), text);
            if (all.length) {
                throw new ParseError(`"${text}" is a reporter; it must be put inside another block's slot`, this.line);
            }
            const wrapped = this.wrapExpression(tokens);
            if (wrapped) return wrapped;
            let message = unknownBlockMessage('block', text, tokens, statementShapes) + bracketHint(tokens);
            if (this.procs.size) {
                message += ` Custom blocks of this sprite: ${[...this.procs.values()].map(p => `"${procShown(p)}"`).join(', ')}.`;
            }
            throw new ParseError(message, this.line);
        }
        return this.build(candidates, found.tokens, text);
    }

    /** "change y by (a) * (-1)": the expression after the block's words needs its own brackets. */
    wrapExpression (tokens) {
        const first = tokens.findIndex(t => t.type === 'group');
        if (first < 1 || !bracketHint(tokens.slice(first - 1))) return null;
        const words = tokens.slice(0, first).map(tokenText).join(' ');
        const rest = tokens.slice(first).map(tokenText).join(' ');
        try {
            const node = this.statement(`${words} (${rest})`);
            this.repairs.push(`"${rest}" needed its own brackets: "${words} (${rest})"`);
            return node;
        } catch (e) {
            return null;
        }
    }

    /** A call to a custom block: its inputs in order, as ARG0, ARG1... */
    call (proc, tokens, source) {
        const args = {};
        let n = 0;
        try {
            for (const token of tokens) {
                if (token.type !== 'group') continue;
                const kind = proc.kinds[n];
                args[`ARG${n}`] = this.arg({kind: kind === 'b' ? 'boolean' : 'text'}, token);
                n++;
            }
        } catch (e) {
            if (!(e instanceof Mismatch)) throw e;
            throw new ParseError(`in "${source}": ${e.message} (the custom block is "${procShown(proc)}")`, this.line);
        }
        return {opcode: 'procedures_call', line: this.line, proc, args};
    }
}

const shapeOf = node => {
    if (node.opcode === 'procedures_definition') return 'hat';
    if (node.opcode === 'procedures_call') return 'stack';
    const shape = BLOCKS_BY_OPCODE.get(node.opcode).shape;
    if (node.opcode === 'control_stop' && node.mutation.hasnext === 'true') return 'stack';
    return shape;
};

/**
 * Splits "move (10) steps // goes right" into code and a trailing comment. "//" counts only outside
 * brackets and after a space, so text like [http://x] is safe.
 * @param {string} line
 * @returns {{code: string, comment: string|null}}
 */
export const splitTrailingComment = line => {
    let depth = 0;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '\\' && line[i + 1]) {
            i++;
            continue;
        }
        if (ch === '[' || ch === '(') depth++;
        else if ((ch === ']' || ch === ')') && depth > 0) depth--;
        else if (depth === 0 && ch === '/' && line[i + 1] === '/' && i > 0 && /\s/.test(line[i - 1])) {
            const comment = line.slice(i + 2).trim();
            return {code: line.slice(0, i).trim(), comment: comment || null};
        }
    }
    return {code: line, comment: null};
};

const isDefine = line => /^define(\s|$)/i.test(line);

/**
 * @param {string} text DSL source.
 * @param {{procedures?: Array<{proccode: string, names: string[], kinds: string[], definitionId?: string}>}} [options]
 *   procedures: custom blocks the target already has (they can be called)
 * @returns {{scripts: Array<object>, errors: Array<{line: number, message: string}>, warnings: Array<object>,
 *   procedures: Array<object>}} procedures: the custom blocks defined in this text
 */
export const parse = (text, options = {}) => {
    const scripts = [];
    const errors = [];
    const warnings = [];
    let script = null;
    let params = null; // inputs of the definition being written
    // Open C blocks: {node, argName, list}
    let frames = [];
    let ended = false; // the current list ended with a cap block

    const currentList = () => (frames.length ? frames[frames.length - 1].list : script.nodes);
    const closeScript = lineNo => {
        if (frames.length) {
            warnings.push({line: lineNo, message: `missing "end" for "${frames[frames.length - 1].node.opcode}"; closed automatically`, fixed: true});
        }
        frames = [];
        script = null;
        params = null;
        ended = false;
    };

    const lines = text.replace(/\r\n?/g, '\n').split('\n');

    // Custom blocks first, so a script may call one defined further down.
    const procs = new Map();
    for (const p of options.procedures || []) {
        const key = procKey(p.proccode);
        if (key) procs.set(key, {...p, existing: true});
    }
    // Names of variables and lists: the project's, and those set/changed/added in this text.
    const names = new Set(options.names || []);
    for (const m of text.matchAll(/(?:set|change|add .*? to|for each)\s+\[([^\]]+?)\s+v\]/gi)) names.add(m[1].trim());
    const defined = new Map(); // line number -> proc
    const procedures = [];
    lines.forEach((raw, index) => {
        const line = splitTrailingComment(raw.trim()).code;
        if (!isDefine(line)) return;
        let proc;
        try {
            proc = parseDefine(line.slice(6));
        } catch (e) {
            errors.push({line: index + 1, message: `in "${line}": ${e.message}`});
            return;
        }
        const key = procKey(proc.proccode);
        const same = procs.get(key);
        if (same) {
            errors.push({line: index + 1, message: same.existing ?
                `the custom block "${procShown(same)}" already exists in this sprite (its definition is script "${same.definitionId}"). ` +
                'To change it, use replace_script on that script; to add another one, choose another name.' :
                `the custom block "${procShown(same)}" is defined twice`});
            return;
        }
        procs.set(key, proc);
        defined.set(index + 1, proc);
        procedures.push(proc);
    });

    lines.forEach((raw, index) => {
        const lineNo = index + 1;
        const trimmed = raw.trim();
        if (trimmed.startsWith('//')) return;
        // A trailing "// ..." explains the block: it becomes a Scratch comment on that block.
        const {code: line, comment} = splitTrailingComment(trimmed);
        if (line === '') {
            // A blank line ends a script, unless a C block is still open.
            if (script && !frames.length) closeScript(lineNo);
            return;
        }
        const lower = line.toLowerCase();
        // The body of a definition with an error is skipped up to the next script.
        const broken = script && script.broken;
        if (broken && (lower === 'end' || lower === 'else')) return;
        if (lower === 'end') {
            if (!frames.length) {
                // An extra "end" closes nothing: leaving it out changes nothing.
                warnings.push({line: lineNo, message: 'an extra "end" (nothing to close) was left out', fixed: true});
                return;
            }
            const frame = frames.pop();
            ended = BLOCKS_BY_OPCODE.get(frame.node.opcode).shape === 'c-cap';
            return;
        }
        if (lower === 'else') {
            const frame = frames[frames.length - 1];
            if (!frame || frame.node.opcode !== 'control_if' || frame.argName !== 'SUBSTACK') {
                errors.push({line: lineNo, message: '"else" must be inside "if <...> then"'});
                return;
            }
            frame.node.opcode = 'control_if_else';
            frame.argName = 'SUBSTACK2';
            frame.list = [];
            frame.node.args.SUBSTACK2 = {type: 'substack', nodes: frame.list};
            ended = false;
            return;
        }

        let node;
        try {
            if (isDefine(line)) {
                const proc = defined.get(lineNo);
                if (!proc) {
                    // Its error is already listed; skip the body too (its inputs are unknown).
                    if (script) closeScript(lineNo);
                    script = {line: lineNo, nodes: [], broken: true};
                    return;
                }
                node = {opcode: 'procedures_definition', line: lineNo, proc, args: {}};
            } else if (broken) {
                let hat = null;
                try {
                    hat = new Parser(lineNo, {procs}).statement(line);
                } catch (e) { /* still inside the skipped body */ }
                if (!hat || shapeOf(hat) !== 'hat') return;
                node = hat;
            } else {
                const parser = new Parser(lineNo, {procs, params, names});
                node = parser.statement(line);
                for (const message of parser.repairs) warnings.push({line: lineNo, message, fixed: true});
            }
            if (comment) node.comment = comment;
        } catch (e) {
            if (!(e instanceof ParseError)) throw e;
            errors.push({line: e.line, message: e.message});
            return;
        }
        const shape = shapeOf(node);
        if (shape === 'hat') {
            if (script) closeScript(lineNo);
            script = {line: lineNo, nodes: [node]};
            scripts.push(script);
            if (node.opcode === 'procedures_definition') params = new Map(node.proc.names.map((n, i) => [n, node.proc.kinds[i]]));
            return;
        }
        if (!script) {
            script = {line: lineNo, nodes: []};
            scripts.push(script);
        }
        if (ended) {
            errors.push({line: lineNo, message: 'no block can come after a cap block ("forever", "stop all", "delete this clone") in the same stack'});
            return;
        }
        currentList().push(node);
        if (shape === 'c' || shape === 'c-cap') {
            const list = [];
            node.args.SUBSTACK = {type: 'substack', nodes: list};
            frames.push({node, argName: 'SUBSTACK', list});
            ended = false;
        } else {
            ended = shape === 'cap';
        }
    });
    if (script) closeScript(lines.length);
    return {scripts: scripts.filter(sc => !sc.broken), errors, warnings, procedures};
};
