/**
 * AST -> blocks in .sb3 format (the "blocks" object of a target in project.json).
 */
import {BLOCKS_BY_OPCODE, PRIMITIVE, toMenuValue} from './catalog.js';
import {parse} from './parser.js';

// Letters and digits only: ids are shown to AI models, which copy them back; brackets and quotes cause mistakes.
const ID_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

/** Random 20-character id (Scratch accepts any string id). */
export const randomId = () => {
    const bytes = new Uint8Array(20);
    globalThis.crypto.getRandomValues(bytes);
    let id = '';
    for (const b of bytes) id += ID_CHARS[b % ID_CHARS.length];
    return id;
};

// Blocks that only work in a sprite (the Stage has no position, costume, clones...).
const SPRITE_ONLY_PREFIXES = ['motion_'];
const SPRITE_ONLY = new Set([
    'looks_sayforsecs', 'looks_say', 'looks_thinkforsecs', 'looks_think', 'looks_switchcostumeto',
    'looks_nextcostume', 'looks_changesizeby', 'looks_setsizeto', 'looks_show', 'looks_hide',
    'looks_gotofrontback', 'looks_goforwardbackwardlayers', 'looks_costumenumbername', 'looks_size',
    'control_start_as_clone', 'control_delete_this_clone', 'event_whenthisspriteclicked', 'event_whentouchingobject',
    'sensing_touchingobject', 'sensing_touchingcolor', 'sensing_coloristouchingcolor',
    'sensing_distanceto', 'sensing_setdragmode', 'pen_stamp', 'pen_penDown', 'pen_penUp',
    'pen_setPenColorToColor', 'pen_changePenColorParamBy', 'pen_setPenColorParamTo',
    'pen_changePenSizeBy', 'pen_setPenSizeTo'
]);
const STAGE_ONLY = new Set(['looks_switchbackdroptoandwait', 'event_whenstageclicked']);

const NUMBER_KINDS = new Set(['number', 'positive', 'whole', 'integer', 'angle']);

/**
 * What the compiler needs to know about the project.
 * @typedef {object} CompileContext
 * @property {boolean} isStage
 * @property {string} targetName
 * @property {string[]} sprites Names of the other sprites.
 * @property {string[]} costumes Costume names of the target.
 * @property {string[]} sounds Sound names of the target.
 * @property {string[]} backdrops Backdrop names.
 * @property {Array<{id: string, name: string, local: boolean}>} variables
 * @property {Array<{id: string, name: string, local: boolean}>} lists
 * @property {Array<{id: string, name: string}>} broadcasts
 * @property {Array<object>} [procedures] Custom blocks of the target (see procedures.js proceduresOf).
 */

const emptyContext = () => ({
    isStage: false, targetName: '', sprites: [], costumes: [], sounds: [], backdrops: [],
    variables: [], lists: [], broadcasts: [], procedures: []
});

class CompileError extends Error {
    constructor (message, line) {
        super(message);
        this.line = line;
    }
}

const quoteList = names => (names.length ? names.map(n => `"${n}"`).join(', ') : '(none)');

class Compiler {
    constructor (ctx, options) {
        this.ctx = {...emptyContext(), ...ctx};
        this.newId = options.idGenerator || randomId;
        this.blocks = {};
        this.comments = {};
        // Statement blocks with a comment: {blockId, text, order} (order = line position, to place the comment).
        this.commented = [];
        this.statementCount = 0;
        this.created = {variables: [], lists: [], broadcasts: []};
        this.extensions = new Set();
        this.errors = [];
        // Slips fixed on the fly: {line, message}, reported as warnings with fixed: true.
        this.repairs = [];
        this.variables = new Map(this.ctx.variables.map(v => [v.name, v]));
        this.lists = new Map(this.ctx.lists.map(v => [v.name, v]));
        this.broadcasts = new Map(this.ctx.broadcasts.map(b => [b.name, b]));
    }

    // ---------- names (variables, lists, broadcasts) ----------

    /** Creates variables/lists/broadcasts named in dropdowns before compiling, so order does not matter. */
    collectNames (scripts) {
        const visit = node => {
            const block = BLOCKS_BY_OPCODE.get(node.opcode);
            for (const [name, arg] of Object.entries(node.args)) {
                if (arg.type === 'substack') arg.nodes.forEach(visit);
                if (arg.type === 'block') visit(arg.node);
                const spec = block ? block.args[name] : null; // custom block calls have no catalog entry
                if (!spec) continue;
                if (arg.type === 'field' && spec.kind === 'variable') this.ensureVariable(arg.value);
                if (arg.type === 'field' && spec.kind === 'list') this.ensureList(arg.value);
                if ((arg.type === 'field' && spec.kind === 'broadcastField') ||
                    (arg.type === 'menu' && spec.kind === 'broadcast')) this.ensureBroadcast(arg.value);
            }
        };
        scripts.forEach(s => s.nodes.forEach(visit));
    }

    ensureVariable (name) {
        if (!this.variables.has(name)) {
            const v = {id: this.newId(), name, local: false};
            this.variables.set(name, v);
            this.created.variables.push(v);
        }
        return this.variables.get(name);
    }

    ensureList (name) {
        if (!this.lists.has(name)) {
            const v = {id: this.newId(), name, local: false};
            this.lists.set(name, v);
            this.created.lists.push(v);
        }
        return this.lists.get(name);
    }

    ensureBroadcast (name) {
        if (!this.broadcasts.has(name)) {
            const b = {id: this.newId(), name};
            this.broadcasts.set(name, b);
            this.created.broadcasts.push(b);
        }
        return this.broadcasts.get(name);
    }

    // ---------- checks ----------

    checkTarget (node) {
        const {opcode} = node;
        if (this.ctx.isStage && (SPRITE_ONLY.has(opcode) || SPRITE_ONLY_PREFIXES.some(p => opcode.startsWith(p)))) {
            throw new CompileError(`"${opcode}" only works in a sprite, not on the Stage`, node.line);
        }
        if (!this.ctx.isStage && STAGE_ONLY.has(opcode)) {
            throw new CompileError(`"${opcode}" only works on the Stage`, node.line);
        }
    }

    refValues (refs) {
        const values = [];
        for (const ref of refs) {
            if (ref === 'sprites') values.push(...this.ctx.sprites);
            if (ref === 'costumes') values.push(...this.ctx.costumes);
            if (ref === 'sounds') values.push(...this.ctx.sounds);
            if (ref === 'backdrops') values.push(...this.ctx.backdrops);
            if (ref === 'variables') values.push(...this.variables.keys());
        }
        return values;
    }

    checkMenuValue (spec, value, line) {
        const stored = toMenuValue(spec, value);
        if (spec.special.includes(stored)) return stored;
        const exact = spec.options.find(o => o.toLowerCase() === value.toLowerCase());
        if (exact) return exact;
        if (this.refValues(spec.refs).includes(value)) return value;
        const allowed = [
            ...spec.special.map(s => ({_random_: 'random position', _mouse_: 'mouse-pointer', _edge_: 'edge', _myself_: 'myself', _stage_: 'Stage'})[s]),
            ...spec.options,
            ...this.refValues(spec.refs)
        ];
        const what = spec.refs.includes('costumes') ? 'a costume of this sprite' :
            spec.refs.includes('sounds') ? 'a sound of this sprite' :
                spec.refs.includes('backdrops') ? 'a backdrop' :
                    spec.refs.includes('sprites') ? 'a sprite in this project' : 'a valid option';
        throw new CompileError(`"${value}" is not ${what}. Allowed: ${quoteList(allowed)}`, line);
    }

    checkFieldValue (spec, value, line) {
        if (spec.options.includes(value)) return value;
        // "([score v] of (Sprite2 v))": the variable belongs to another sprite, which is not checked here.
        if (spec.refs.includes('variables')) return value;
        if (spec.refs.length) {
            if (this.refValues(spec.refs).includes(value)) return value;
            throw new CompileError(`"${value}" is not valid here. Allowed: ${quoteList([...spec.options, ...this.refValues(spec.refs)])}`, line);
        }
        return value;
    }

    // ---------- emitting blocks ----------

    /** Emits a chain of statements; returns the first block id (or null). */
    emitChain (nodes, parentId) {
        let firstId = null;
        let prevId = null;
        for (const node of nodes) {
            const order = this.statementCount++;
            const id = this.emitBlock(node, prevId || parentId, false);
            if (node.comment) this.commented.push({blockId: id, text: node.comment, order});
            if (prevId) this.blocks[prevId].next = id;
            else firstId = id;
            prevId = id;
        }
        return firstId;
    }

    /**
     * Gives the custom blocks defined in this text their input ids: the old ids when a definition is
     * rewritten with the same name and inputs (calls elsewhere keep working), new ones otherwise.
     */
    assignProcedureIds (procedures, reuse = []) {
        for (const proc of procedures) {
            const old = reuse.find(r => r.proccode === proc.proccode && r.argumentids.length === proc.kinds.length);
            proc.argumentids = old ? [...old.argumentids] : proc.kinds.map(() => this.newId());
        }
    }

    /** define ...: procedures_definition -> procedures_prototype (shadow) -> argument reporter shadows. */
    emitDefinition (node) {
        const {proc} = node;
        const id = this.newId();
        const protoId = this.newId();
        const proto = {
            opcode: 'procedures_prototype', next: null, parent: id, inputs: {}, fields: {}, shadow: true, topLevel: false,
            mutation: {
                tagName: 'mutation', children: [], proccode: proc.proccode,
                argumentids: JSON.stringify(proc.argumentids),
                argumentnames: JSON.stringify(proc.names),
                argumentdefaults: JSON.stringify(proc.kinds.map(k => (k === 'b' ? 'false' : ''))),
                warp: String(!!proc.warp)
            }
        };
        proc.argumentids.forEach((argId, i) => {
            const shadowId = this.newId();
            this.blocks[shadowId] = {
                opcode: proc.kinds[i] === 'b' ? 'argument_reporter_boolean' : 'argument_reporter_string_number',
                next: null, parent: protoId, inputs: {}, fields: {VALUE: [proc.names[i], null]}, shadow: true, topLevel: false
            };
            proto.inputs[argId] = [1, shadowId];
        });
        this.blocks[protoId] = proto;
        this.blocks[id] = {
            opcode: 'procedures_definition', next: null, parent: null, inputs: {custom_block: [1, protoId]},
            fields: {}, shadow: false, topLevel: true
        };
        return id;
    }

    /** A call: procedures_call with the definition's proccode and input ids. */
    emitCall (node, parentId) {
        const {proc} = node;
        const id = this.newId();
        const out = {
            opcode: 'procedures_call', next: null, parent: parentId, inputs: {}, fields: {}, shadow: false, topLevel: false,
            mutation: {
                tagName: 'mutation', children: [], proccode: proc.proccode,
                argumentids: JSON.stringify(proc.argumentids), warp: String(!!proc.warp)
            }
        };
        this.blocks[id] = out;
        proc.argumentids.forEach((argId, i) => {
            const arg = node.args[`ARG${i}`] || {type: 'empty'};
            const spec = proc.kinds[i] === 'b' ? {kind: 'boolean'} : {kind: 'text', default: ''};
            this.emitArg(out, id, argId, spec, arg, node.line);
        });
        return id;
    }

    /** (size) or <fast> inside a definition. */
    emitParam (arg, parentId) {
        const id = this.newId();
        this.blocks[id] = {
            opcode: arg.boolean ? 'argument_reporter_boolean' : 'argument_reporter_string_number',
            next: null, parent: parentId, inputs: {}, fields: {VALUE: [arg.name, null]}, shadow: false, topLevel: false
        };
        return id;
    }

    emitBlock (node, parentId, topLevel) {
        if (node.opcode === 'procedures_definition') return this.emitDefinition(node);
        if (node.opcode === 'procedures_call') return this.emitCall(node, parentId);
        this.checkTarget(node);
        const block = BLOCKS_BY_OPCODE.get(node.opcode);
        if (block.extension) this.extensions.add(block.extension);
        const id = this.newId();
        const out = {
            opcode: node.opcode,
            next: null,
            parent: topLevel ? null : parentId,
            inputs: {},
            fields: {},
            shadow: false,
            topLevel
        };
        this.blocks[id] = out;
        if (node.mutation) out.mutation = {...node.mutation};
        for (const [name, spec] of Object.entries(block.args)) {
            const arg = node.args[name] || {type: 'empty'};
            this.emitArg(out, id, name, spec, arg, node.line);
        }
        return id;
    }

    /** A reporter going into a slot: a block id, or a compact [12, name, id] / [13, name, id] for variables/lists. */
    emitReporter (arg, parentId, line) {
        if (arg.type === 'block') return this.emitBlock(arg.node, parentId, false);
        if (arg.type === 'param') return this.emitParam(arg, parentId);
        // arg.type === 'name'
        if (this.variables.has(arg.name)) {
            const v = this.variables.get(arg.name);
            if (arg.dropdown) this.repairs.push({line, message: `"[${arg.name} v]" was read as the variable "(${arg.name})"`});
            return [PRIMITIVE.variable, v.name, v.id];
        }
        if (this.lists.has(arg.name)) {
            const l = this.lists.get(arg.name);
            return [PRIMITIVE.list, l.name, l.id];
        }
        throw new CompileError(
            `unknown reporter or variable "${arg.name}". Variables: ${quoteList([...this.variables.keys()])}. ` +
            'Create a variable with "set [name v] to (0)" first, or use a reporter block.',
            line
        );
    }

    emitArg (out, id, name, spec, arg, line) {
        const {kind} = spec;
        if (NUMBER_KINDS.has(kind) || kind === 'text' || kind === 'color') {
            const prim = PRIMITIVE[kind];
            if (arg.type === 'literal') {
                if (kind === 'color' && !/^#[0-9a-fA-F]{6}$/.test(arg.value)) {
                    throw new CompileError(`"${arg.value}" is not a color; use [#rrggbb]`, line);
                }
                out.inputs[name] = [1, [prim, arg.value]];
            } else if (arg.type === 'empty') {
                out.inputs[name] = [1, [prim, kind === 'color' ? spec.default : '']];
            } else {
                out.inputs[name] = [3, this.emitReporter(arg, id, line), [prim, spec.default]];
            }
            return;
        }
        if (kind === 'boolean') {
            if (arg.type === 'block') out.inputs[name] = [2, this.emitBlock(arg.node, id, false)];
            if (arg.type === 'param') out.inputs[name] = [2, this.emitParam(arg, id)];
            return;
        }
        if (kind === 'substack') {
            if (arg.type === 'substack' && arg.nodes.length) out.inputs[name] = [2, this.emitChain(arg.nodes, id)];
            return;
        }
        if (kind === 'menu' && arg.type === 'name' && !this.variables.has(arg.name) && !this.lists.has(arg.name)) {
            // "(wave)" where "(wave v)" was meant: a menu choice written without " v".
            try {
                this.checkMenuValue(spec, arg.name, line);
                this.repairs.push({line, message: `"(${arg.name})" was read as the menu choice "(${arg.name} v)"`});
                arg = {type: 'menu', value: arg.name};
            } catch (e) { /* not a choice either: reported below as an unknown reporter */ }
        }
        if (kind === 'menu') {
            const value = arg.type === 'menu' ? this.checkMenuValue(spec, arg.value, line) : this.defaultMenuValue(spec);
            const shadowId = this.newId();
            this.blocks[shadowId] = {
                opcode: spec.menuOpcode,
                next: null,
                parent: id,
                inputs: {},
                fields: {[spec.field]: [value, null]},
                shadow: true,
                topLevel: false
            };
            if (arg.type === 'block' || arg.type === 'name' || arg.type === 'param') {
                out.inputs[name] = [3, this.emitReporter(arg, id, line), shadowId];
            } else {
                out.inputs[name] = [1, shadowId];
            }
            return;
        }
        if (kind === 'broadcast') {
            if (arg.type === 'menu') {
                const b = this.ensureBroadcast(arg.value);
                out.inputs[name] = [1, [PRIMITIVE.broadcast, b.name, b.id]];
            } else {
                const fallback = this.broadcasts.size ? [...this.broadcasts.values()][0] : this.ensureBroadcast('message1');
                const shadow = [PRIMITIVE.broadcast, fallback.name, fallback.id];
                out.inputs[name] = arg.type === 'empty' ? [1, shadow] : [3, this.emitReporter(arg, id, line), shadow];
            }
            return;
        }
        if (kind === 'field') {
            const value = arg.type === 'field' ? this.checkFieldValue(spec, arg.value, line) : spec.default;
            if (value === undefined) throw new CompileError(`missing value for ${name}`, line);
            out.fields[name] = [value, null];
            return;
        }
        if (kind === 'variable' || kind === 'list') {
            if (arg.type !== 'field') throw new CompileError(`missing ${kind} name`, line);
            const v = kind === 'variable' ? this.ensureVariable(arg.value) : this.ensureList(arg.value);
            out.fields[name] = [v.name, v.id];
            return;
        }
        if (kind === 'broadcastField') {
            if (arg.type !== 'field') throw new CompileError('missing message name', line);
            const b = this.ensureBroadcast(arg.value);
            out.fields[name] = [b.name, b.id];
        }
    }

    defaultMenuValue (spec) {
        if (spec.default !== undefined) return spec.default;
        const refs = this.refValues(spec.refs);
        if (refs.length) return refs[0];
        if (spec.options.length) return spec.options[0];
        return '';
    }
}

/**
 * Compiles DSL text into .sb3 blocks for one target.
 * @param {string} text DSL source.
 * @param {CompileContext} ctx Project facts (see contextFromProject).
 * @param {{x?: number, y?: number, idGenerator?: () => string, reuseProcedures?: Array<object>}} [options]
 *   reuseProcedures: definitions being replaced; one rewritten with the same name and inputs keeps its ids
 * @returns {{ok: boolean, errors: Array<{line: number, message: string}>, warnings: Array<object>,
 *   blocks: object, topLevelIds: string[], created: object, extensions: string[]}}
 */
export const compile = (text, ctx = {}, options = {}) => {
    const parsed = parse(text, {
        procedures: ctx.procedures || [],
        names: [...(ctx.variables || []), ...(ctx.lists || [])].map(v => v.name)
    });
    const compiler = new Compiler(ctx, options);
    const result = {
        ok: false,
        errors: [...parsed.errors],
        warnings: [...parsed.warnings],
        blocks: {},
        comments: {},
        topLevelIds: [],
        created: compiler.created,
        extensions: []
    };
    if (result.errors.length) return result;

    compiler.assignProcedureIds(parsed.procedures, options.reuseProcedures);
    compiler.collectNames(parsed.scripts);
    let y = options.y || 0;
    const x = options.x || 0;
    for (const script of parsed.scripts) {
        try {
            const firstOrder = compiler.statementCount;
            const firstComment = compiler.commented.length;
            const firstId = compiler.emitChain(script.nodes, null);
            const top = compiler.blocks[firstId];
            top.topLevel = true;
            top.parent = null;
            top.x = x;
            top.y = y;
            // Comments sit to the right of the script, level with their block.
            for (const c of compiler.commented.slice(firstComment)) {
                const commentId = compiler.newId();
                compiler.comments[commentId] = {
                    blockId: c.blockId, x: x + 380, y: y + (48 * (c.order - firstOrder)),
                    width: 240, height: 64, minimized: false, text: c.text
                };
                compiler.blocks[c.blockId].comment = commentId;
            }
            result.topLevelIds.push(firstId);
            y += 64 + 48 * countLines(script.nodes);
        } catch (e) {
            if (!(e instanceof CompileError)) throw e;
            result.errors.push({line: e.line, message: e.message});
        }
    }
    result.warnings.push(...compiler.repairs.map(r => ({...r, fixed: true})));
    result.blocks = compiler.blocks;
    result.comments = compiler.comments;
    result.extensions = [...compiler.extensions];
    result.ok = result.errors.length === 0;
    return result;
};

const countLines = nodes => nodes.reduce((sum, node) => {
    let n = 1;
    for (const arg of Object.values(node.args)) {
        if (arg.type === 'substack') n += countLines(arg.nodes) + 1;
    }
    return sum + n;
}, 0);
