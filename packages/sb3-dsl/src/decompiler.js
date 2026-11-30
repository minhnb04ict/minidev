/**
 * Blocks in .sb3 format -> DSL text, one entry per script.
 * Blocks outside the catalog are shown as comments and the script is marked unsupported,
 * so an agent knows not to rewrite it.
 */
import {BLOCKS_BY_OPCODE, PRIMITIVE, fromMenuValue} from './catalog.js';
import {NO_REFRESH, procKey, procText} from './procedures.js';

const jsonList = text => {
    try {
        const value = JSON.parse(text);
        return Array.isArray(value) ? value : [];
    } catch (e) {
        return [];
    }
};

const NUMBER_KINDS = new Set(['number', 'positive', 'whole', 'integer', 'angle']);
// Field dropdowns stored in upper case but nicer to read in lower case (the parser accepts both).
const LOWERCASE_FIELDS = new Set(['EFFECT', 'WHENGREATERTHANMENU', 'CURRENTMENU']);

const escapeText = s => String(s).replace(/\\/g, '\\\\').replace(/]/g, '\\]');
const isNumeric = s => /^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(String(s).trim());

const oneLine = text => String(text).replace(/\s*\n\s*/g, ' ').trim();

class Decompiler {
    constructor (blocks, comments = {}) {
        this.blocks = blocks;
        this.comments = comments;
        this.supported = true;
    }

    /** " // text" for a block with a comment (written back as a trailing comment). */
    commentOf (block) {
        const comment = block.comment && this.comments[block.comment];
        return comment && comment.text ? ` // ${oneLine(comment.text)}` : '';
    }

    unsupported (opcode) {
        this.supported = false;
        return `?${opcode}?`;
    }

    /** The text of a primitive like [4, "10"] or [12, "score", "id"]. */
    primitive (prim, kind) {
        const [code, value] = prim;
        if (code === PRIMITIVE.variable || code === PRIMITIVE.list) return `(${value})`;
        if (code === PRIMITIVE.broadcast) return `(${value} v)`;
        // Numbers read better as (10), also in text slots; the parser keeps them as text there.
        if (isNumeric(value) || (NUMBER_KINDS.has(kind) && value === '')) return `(${String(value).trim()})`;
        return `[${escapeText(value)}]`;
    }

    /** Reporter or boolean block as an argument: "(x position)" or "<mouse down?>". */
    expression (id) {
        if (Array.isArray(id)) return this.primitive(id);
        const block = this.blocks[id];
        if (!block) return '()';
        if (block.opcode === 'data_variable') return `(${block.fields.VARIABLE[0]})`;
        if (block.opcode === 'data_listcontents') return `(${block.fields.LIST[0]})`;
        if (block.opcode === 'argument_reporter_string_number') return `(${block.fields.VALUE[0]})`;
        if (block.opcode === 'argument_reporter_boolean') return `<${block.fields.VALUE[0]}>`;
        const def = BLOCKS_BY_OPCODE.get(block.opcode);
        if (!def) return `(${this.unsupported(block.opcode)})`;
        const body = this.fill(def, block);
        return def.shape === 'boolean' ? `<${body}>` : `(${body})`;
    }

    arg (spec, block, name) {
        const input = block.inputs[name];
        const fieldValue = block.fields[name] && block.fields[name][0];
        switch (spec.kind) {
        case 'boolean':
            return input && input[1] ? this.expression(input[1]) : '<>';
        case 'menu': {
            if (!input) return '()';
            if (input[0] === 3) return this.expression(input[1]);
            const shadow = this.blocks[input[1]];
            const value = shadow && shadow.fields[spec.field] ? shadow.fields[spec.field][0] : '';
            const shown = fromMenuValue(value);
            // Names with brackets are written in [...] so the tokenizer can find the end.
            return /[()]/.test(shown) ? `[${escapeText(shown)} v]` : `(${shown} v)`;
        }
        case 'broadcast':
            if (!input) return '()';
            return input[0] === 3 ? this.expression(input[1]) : this.primitive(input[1]);
        case 'field':
        case 'variable':
        case 'list':
        case 'broadcastField': {
            const shown = LOWERCASE_FIELDS.has(name) ? String(fieldValue).toLowerCase() : fieldValue;
            return `[${escapeText(shown)} v]`;
        }
        default: {
            // number / text / color slots
            if (!input) return spec.kind === 'text' ? '[]' : '()';
            if (input[0] === 3 || (input[0] === 2 && typeof input[1] === 'string')) {
                return this.expression(input[1]);
            }
            const value = input[1];
            if (Array.isArray(value)) return this.primitive(value, spec.kind);
            // [1, shadowId] with a shadow block (older projects)
            const shadow = this.blocks[value];
            if (shadow) {
                const field = Object.values(shadow.fields)[0];
                return this.primitive([spec.kind === 'text' ? PRIMITIVE.text : PRIMITIVE.number, field ? field[0] : ''], spec.kind);
            }
            return '()';
        }
        }
    }

    /** The block's first template with its arguments filled in. */
    fill (def, block) {
        return def.text[0]
            .split(/\s+/)
            .map(part => {
                const m = /^%([A-Z][A-Z0-9_]*)$/.exec(part);
                return m ? this.arg(def.args[m[1]], block, m[1]) : part;
            })
            .join(' ')
            .replace(/ \?/g, '?');
    }

    /** "define jump (height) <fast>" from a procedures_definition. */
    definition (block) {
        const proto = block.inputs.custom_block && this.blocks[block.inputs.custom_block[1]];
        const m = proto && proto.mutation;
        if (!m || procKey(m.proccode) === null) return null;
        const names = jsonList(m.argumentnames);
        const text = procText(m.proccode, (kind, i) => (kind === 'b' ? `<${names[i]}>` : `(${names[i]})`));
        return `define ${text}${m.warp === true || m.warp === 'true' ? ` ${NO_REFRESH}` : ''}`;
    }

    /** "jump (10) <touching (edge v)?>" from a procedures_call. */
    call (block) {
        const m = block.mutation;
        if (!m || procKey(m.proccode) === null) return null;
        const ids = jsonList(m.argumentids);
        return procText(m.proccode, (kind, i) => this.arg({kind: kind === 'b' ? 'boolean' : 'text'}, block, ids[i]));
    }

    stack (id, depth, lines) {
        const pad = '  '.repeat(depth);
        let current = id;
        while (current) {
            const block = this.blocks[current];
            if (!block) break;
            const def = BLOCKS_BY_OPCODE.get(block.opcode);
            const custom = block.opcode === 'procedures_definition' ? this.definition(block) :
                block.opcode === 'procedures_call' ? this.call(block) : undefined;
            if (custom) {
                lines.push(pad + custom + this.commentOf(block));
            } else if (!def) {
                lines.push(`${pad}// unsupported block: ${block.opcode}`);
                this.supported = false;
            } else if (def.shape === 'reporter' || def.shape === 'boolean') {
                lines.push(`${pad}${this.expression(current)}`);
            } else {
                lines.push(pad + this.fill(def, block) + this.commentOf(block));
                if (def.shape === 'c' || def.shape === 'c-cap') {
                    const sub = block.inputs.SUBSTACK;
                    if (sub && sub[1]) this.stack(sub[1], depth + 1, lines);
                    if (block.opcode === 'control_if_else') {
                        lines.push(`${pad}else`);
                        const sub2 = block.inputs.SUBSTACK2;
                        if (sub2 && sub2[1]) this.stack(sub2[1], depth + 1, lines);
                    }
                    lines.push(`${pad}end`);
                }
            }
            current = block.next;
        }
    }
}

/**
 * @param {object} blocks The target's blocks in .sb3 format.
 * @returns {Array<{id: string, text: string, x: number, y: number, supported: boolean}>}
 *   Scripts in reading order (top to bottom, then left to right).
 */
export const decompile = (blocks, comments = {}) => {
    const scripts = [];
    for (const [id, block] of Object.entries(blocks)) {
        // Loose variable reporters are stored as arrays: [12, name, id, x, y].
        if (Array.isArray(block)) {
            scripts.push({id, text: `(${block[1]})`, x: block[3] || 0, y: block[4] || 0, supported: true});
            continue;
        }
        if (!block.topLevel || block.shadow) continue;
        const d = new Decompiler(blocks, comments);
        const lines = [];
        d.stack(id, 0, lines);
        scripts.push({id, text: lines.join('\n'), x: block.x || 0, y: block.y || 0, supported: d.supported});
    }
    scripts.sort((a, b) => (a.y - b.y) || (a.x - b.x));
    return scripts;
};

/** All scripts of a target as one DSL text (scripts separated by blank lines). */
export const decompileToText = (blocks, comments) => decompile(blocks, comments).map(s => s.text).join('\n\n');
