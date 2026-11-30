/**
 * The blocks MiniDev's DSL knows: every one exists in vanilla Scratch 3.
 * This list is also the whitelist: anything not here cannot be written by the DSL.
 *
 * Entry fields:
 * - opcode: Scratch opcode.
 * - shape: 'hat' | 'stack' | 'cap' | 'c' | 'c-cap' | 'reporter' | 'boolean'.
 * - text: one or more templates. %NAME is an argument; the first template is used when writing text.
 * - args: NAME -> argument spec (see ARG below).
 * - extension: extension id that must be listed in project.extensions (for example 'pen').
 */

// Shadow primitive codes used by the .sb3 format.
export const PRIMITIVE = {
    number: 4,
    positive: 5,
    whole: 6,
    integer: 7,
    angle: 8,
    color: 9,
    text: 10,
    broadcast: 11,
    variable: 12,
    list: 13
};

const KEYS = [
    'space', 'up arrow', 'down arrow', 'left arrow', 'right arrow', 'any',
    ...'abcdefghijklmnopqrstuvwxyz'.split(''),
    ...'0123456789'.split('')
];

/** Friendly names the DSL accepts for Scratch's special menu values. */
const SPECIAL = {
    'random position': '_random_',
    'random': '_random_',
    'mouse-pointer': '_mouse_',
    'mouse pointer': '_mouse_',
    'mouse': '_mouse_',
    'edge': '_edge_',
    'myself': '_myself_',
    'stage': '_stage_'
};
const SPECIAL_REVERSE = {
    _random_: 'random position',
    _mouse_: 'mouse-pointer',
    _edge_: 'edge',
    _myself_: 'myself',
    _stage_: 'Stage'
};

// Argument spec helpers.
const num = (def = 0) => ({kind: 'number', default: String(def)});
const positive = def => ({kind: 'positive', default: String(def)});
const whole = def => ({kind: 'whole', default: String(def)});
const integer = def => ({kind: 'integer', default: String(def)});
const angle = def => ({kind: 'angle', default: String(def)});
const text = (def = '') => ({kind: 'text', default: String(def)});
const color = (def = '#ff0000') => ({kind: 'color', default: def});
const bool = () => ({kind: 'boolean'});
const substack = () => ({kind: 'substack'});
/**
 * A dropdown stored as a separate shadow block (it can hold a reporter instead).
 * refs: what the value names ('sprites', 'costumes', 'sounds', 'backdrops') besides fixed options.
 */
const menu = (menuOpcode, field, {options = [], refs = [], special = [], def}) => ({
    kind: 'menu', menuOpcode, field, options, refs, special, default: def
});
/** A dropdown stored as a field on the block itself (cannot hold a reporter). */
const field = (options, {aliases = {}, refs = [], def} = {}) => ({
    kind: 'field', options, aliases, refs, default: def === undefined ? options[0] : def
});
const variableField = () => ({kind: 'variable'});
const listField = () => ({kind: 'list'});
const broadcastInput = () => ({kind: 'broadcast'});
const broadcastField = () => ({kind: 'broadcastField'});

const EFFECTS = ['COLOR', 'FISHEYE', 'WHIRL', 'PIXELATE', 'MOSAIC', 'BRIGHTNESS', 'GHOST'];
const SOUND_EFFECTS = ['PITCH', 'PAN'];
const MATHOPS = ['abs', 'floor', 'ceiling', 'sqrt', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'ln', 'log', 'e ^', '10 ^'];
const PROPERTIES = [
    'x position', 'y position', 'direction', 'costume #', 'costume name', 'size', 'volume',
    'backdrop #', 'backdrop name'
];

const B = (opcode, shape, textOrTexts, args = {}, extra = {}) => ({
    opcode,
    shape,
    text: Array.isArray(textOrTexts) ? textOrTexts : [textOrTexts],
    args,
    ...extra
});

export const BLOCKS = [
    // ---------------- Motion ----------------
    B('motion_movesteps', 'stack', 'move %STEPS steps', {STEPS: num(10)}),
    B('motion_turnright', 'stack', ['turn right %DEGREES degrees', 'turn cw %DEGREES degrees', 'turn ↻ %DEGREES degrees'], {DEGREES: num(15)}),
    B('motion_turnleft', 'stack', ['turn left %DEGREES degrees', 'turn ccw %DEGREES degrees', 'turn ↺ %DEGREES degrees'], {DEGREES: num(15)}),
    B('motion_goto', 'stack', 'go to %TO', {
        TO: menu('motion_goto_menu', 'TO', {refs: ['sprites'], special: ['_random_', '_mouse_'], def: '_random_'})
    }),
    B('motion_gotoxy', 'stack', 'go to x: %X y: %Y', {X: num(0), Y: num(0)}),
    B('motion_glideto', 'stack', ['glide %SECS secs to %TO', 'glide %SECS seconds to %TO'], {
        SECS: num(1),
        TO: menu('motion_glideto_menu', 'TO', {refs: ['sprites'], special: ['_random_', '_mouse_'], def: '_random_'})
    }),
    B('motion_glidesecstoxy', 'stack', ['glide %SECS secs to x: %X y: %Y', 'glide %SECS seconds to x: %X y: %Y'], {
        SECS: num(1), X: num(0), Y: num(0)
    }),
    B('motion_pointindirection', 'stack', ['point in direction %DIRECTION', 'set direction to %DIRECTION'], {DIRECTION: angle(90)}),
    B('motion_pointtowards', 'stack', 'point towards %TOWARDS', {
        TOWARDS: menu('motion_pointtowards_menu', 'TOWARDS', {refs: ['sprites'], special: ['_mouse_'], def: '_mouse_'})
    }),
    B('motion_changexby', 'stack', 'change x by %DX', {DX: num(10)}),
    B('motion_setx', 'stack', 'set x to %X', {X: num(0)}),
    B('motion_changeyby', 'stack', 'change y by %DY', {DY: num(10)}),
    B('motion_sety', 'stack', 'set y to %Y', {Y: num(0)}),
    B('motion_ifonedgebounce', 'stack', 'if on edge, bounce'),
    B('motion_setrotationstyle', 'stack', 'set rotation style %STYLE', {
        STYLE: field(['left-right', 'don\'t rotate', 'all around'])
    }),
    B('motion_xposition', 'reporter', 'x position'),
    B('motion_yposition', 'reporter', 'y position'),
    B('motion_direction', 'reporter', 'direction'),

    // ---------------- Looks ----------------
    B('looks_sayforsecs', 'stack', ['say %MESSAGE for %SECS seconds', 'say %MESSAGE for %SECS secs'], {MESSAGE: text('Hello!'), SECS: num(2)}),
    B('looks_say', 'stack', 'say %MESSAGE', {MESSAGE: text('Hello!')}),
    B('looks_thinkforsecs', 'stack', ['think %MESSAGE for %SECS seconds', 'think %MESSAGE for %SECS secs'], {MESSAGE: text('Hmm...'), SECS: num(2)}),
    B('looks_think', 'stack', 'think %MESSAGE', {MESSAGE: text('Hmm...')}),
    B('looks_switchcostumeto', 'stack', 'switch costume to %COSTUME', {
        COSTUME: menu('looks_costume', 'COSTUME', {refs: ['costumes']})
    }),
    B('looks_nextcostume', 'stack', 'next costume'),
    B('looks_switchbackdropto', 'stack', 'switch backdrop to %BACKDROP', {
        BACKDROP: menu('looks_backdrops', 'BACKDROP', {
            refs: ['backdrops'], options: ['next backdrop', 'previous backdrop', 'random backdrop']
        })
    }),
    B('looks_switchbackdroptoandwait', 'stack', 'switch backdrop to %BACKDROP and wait', {
        BACKDROP: menu('looks_backdrops', 'BACKDROP', {
            refs: ['backdrops'], options: ['next backdrop', 'previous backdrop', 'random backdrop']
        })
    }, {stageOnly: true}),
    B('looks_nextbackdrop', 'stack', 'next backdrop'),
    B('looks_changesizeby', 'stack', 'change size by %CHANGE', {CHANGE: num(10)}),
    B('looks_setsizeto', 'stack', 'set size to %SIZE %', {SIZE: num(100)}),
    B('looks_changeeffectby', 'stack', 'change %EFFECT effect by %CHANGE', {
        EFFECT: field(EFFECTS), CHANGE: num(25)
    }),
    B('looks_seteffectto', 'stack', 'set %EFFECT effect to %VALUE', {
        EFFECT: field(EFFECTS), VALUE: num(0)
    }),
    B('looks_cleargraphiceffects', 'stack', 'clear graphic effects'),
    B('looks_show', 'stack', 'show'),
    B('looks_hide', 'stack', 'hide'),
    B('looks_gotofrontback', 'stack', 'go to %FRONT_BACK layer', {FRONT_BACK: field(['front', 'back'])}),
    B('looks_goforwardbackwardlayers', 'stack', 'go %FORWARD_BACKWARD %NUM layers', {
        FORWARD_BACKWARD: field(['forward', 'backward']), NUM: integer(1)
    }),
    B('looks_costumenumbername', 'reporter', 'costume %NUMBER_NAME', {NUMBER_NAME: field(['number', 'name'])}),
    B('looks_backdropnumbername', 'reporter', 'backdrop %NUMBER_NAME', {NUMBER_NAME: field(['number', 'name'])}),
    B('looks_size', 'reporter', 'size'),

    // ---------------- Sound ----------------
    B('sound_playuntildone', 'stack', 'play sound %SOUND_MENU until done', {
        SOUND_MENU: menu('sound_sounds_menu', 'SOUND_MENU', {refs: ['sounds']})
    }),
    B('sound_play', 'stack', 'start sound %SOUND_MENU', {
        SOUND_MENU: menu('sound_sounds_menu', 'SOUND_MENU', {refs: ['sounds']})
    }),
    B('sound_stopallsounds', 'stack', 'stop all sounds'),
    B('sound_changeeffectby', 'stack', 'change %EFFECT effect by %VALUE', {
        EFFECT: field(SOUND_EFFECTS), VALUE: num(10)
    }),
    B('sound_seteffectto', 'stack', 'set %EFFECT effect to %VALUE', {
        EFFECT: field(SOUND_EFFECTS), VALUE: num(100)
    }),
    B('sound_cleareffects', 'stack', 'clear sound effects'),
    B('sound_changevolumeby', 'stack', 'change volume by %VOLUME', {VOLUME: num(-10)}),
    B('sound_setvolumeto', 'stack', 'set volume to %VOLUME %', {VOLUME: num(100)}),
    B('sound_volume', 'reporter', 'volume'),

    // ---------------- Events ----------------
    B('event_whenflagclicked', 'hat', ['when flag clicked', 'when green flag clicked']),
    B('event_whenkeypressed', 'hat', ['when %KEY_OPTION key pressed', 'when key %KEY_OPTION pressed'], {KEY_OPTION: field(KEYS)}),
    B('event_whenthisspriteclicked', 'hat', 'when this sprite clicked'),
    B('event_whenstageclicked', 'hat', 'when stage clicked'),
    B('event_whenbackdropswitchesto', 'hat', 'when backdrop switches to %BACKDROP', {
        BACKDROP: field([], {refs: ['backdrops']})
    }),
    B('event_whengreaterthan', 'hat', 'when %WHENGREATERTHANMENU > %VALUE', {
        WHENGREATERTHANMENU: field(['LOUDNESS', 'TIMER']), VALUE: num(10)
    }),
    B('event_whentouchingobject', 'hat', 'when this sprite touches %TOUCHINGOBJECTMENU', {
        TOUCHINGOBJECTMENU: menu('event_touchingobjectmenu', 'TOUCHINGOBJECTMENU', {
            refs: ['sprites'], special: ['_mouse_', '_edge_'], def: '_mouse_'
        })
    }, {hidden: true}),
    B('event_whenbroadcastreceived', 'hat', 'when I receive %BROADCAST_OPTION', {BROADCAST_OPTION: broadcastField()}),
    B('event_broadcast', 'stack', 'broadcast %BROADCAST_INPUT', {BROADCAST_INPUT: broadcastInput()}),
    B('event_broadcastandwait', 'stack', 'broadcast %BROADCAST_INPUT and wait', {BROADCAST_INPUT: broadcastInput()}),

    // ---------------- Control ----------------
    B('control_wait', 'stack', ['wait %DURATION seconds', 'wait %DURATION secs', 'wait %DURATION'], {DURATION: positive(1)}),
    B('control_repeat', 'c', 'repeat %TIMES', {TIMES: whole(10), SUBSTACK: substack()}),
    B('control_forever', 'c-cap', 'forever', {SUBSTACK: substack()}),
    B('control_if', 'c', 'if %CONDITION then', {CONDITION: bool(), SUBSTACK: substack()}),
    // control_if_else is written as "if ... then / else / end"; the parser switches to it on "else".
    B('control_if_else', 'c', 'if %CONDITION then', {CONDITION: bool(), SUBSTACK: substack(), SUBSTACK2: substack()}, {internal: true}),
    B('control_wait_until', 'stack', 'wait until %CONDITION', {CONDITION: bool()}),
    B('control_repeat_until', 'c', 'repeat until %CONDITION', {CONDITION: bool(), SUBSTACK: substack()}),
    B('control_stop', 'cap', 'stop %STOP_OPTION', {
        STOP_OPTION: field(['all', 'this script', 'other scripts in sprite'], {
            aliases: {'other scripts in stage': 'other scripts in sprite'}
        })
    }),
    B('control_start_as_clone', 'hat', 'when I start as a clone'),
    B('control_create_clone_of', 'stack', 'create clone of %CLONE_OPTION', {
        CLONE_OPTION: menu('control_create_clone_of_menu', 'CLONE_OPTION', {refs: ['sprites'], special: ['_myself_'], def: '_myself_'})
    }),
    B('control_delete_this_clone', 'cap', 'delete this clone'),
    // Blocks that work in Scratch 3 but are hidden from its palette (hidden: true). They run in the official
    // VM and open in the official editor. Scratch 2 leftovers that do nothing in Scratch 3 (scroll, stretch,
    // hide all sprites, user id...) are left out on purpose: a script using them would silently do nothing.
    B('control_while', 'c', 'while %CONDITION', {CONDITION: bool(), SUBSTACK: substack()}, {hidden: true}),
    B('control_for_each', 'c', 'for each %VARIABLE in %VALUE', {VARIABLE: variableField(), VALUE: whole(10), SUBSTACK: substack()}, {hidden: true}),
    B('control_all_at_once', 'c', 'all at once', {SUBSTACK: substack()}, {hidden: true}),
    B('control_get_counter', 'reporter', 'counter', {}, {hidden: true}),
    B('control_incr_counter', 'stack', 'increment counter', {}, {hidden: true}),
    B('control_clear_counter', 'stack', 'clear counter', {}, {hidden: true}),

    // ---------------- Sensing ----------------
    B('sensing_touchingobject', 'boolean', 'touching %TOUCHINGOBJECTMENU ?', {
        TOUCHINGOBJECTMENU: menu('sensing_touchingobjectmenu', 'TOUCHINGOBJECTMENU', {
            refs: ['sprites'], special: ['_mouse_', '_edge_'], def: '_mouse_'
        })
    }),
    B('sensing_touchingcolor', 'boolean', 'touching color %COLOR ?', {COLOR: color()}),
    B('sensing_coloristouchingcolor', 'boolean', 'color %COLOR is touching %COLOR2 ?', {COLOR: color(), COLOR2: color('#00ff00')}),
    B('sensing_distanceto', 'reporter', 'distance to %DISTANCETOMENU', {
        DISTANCETOMENU: menu('sensing_distancetomenu', 'DISTANCETOMENU', {refs: ['sprites'], special: ['_mouse_'], def: '_mouse_'})
    }),
    B('sensing_askandwait', 'stack', 'ask %QUESTION and wait', {QUESTION: text('What\'s your name?')}),
    B('sensing_answer', 'reporter', 'answer'),
    B('sensing_keypressed', 'boolean', 'key %KEY_OPTION pressed ?', {
        KEY_OPTION: menu('sensing_keyoptions', 'KEY_OPTION', {options: KEYS, def: 'space'})
    }),
    B('sensing_mousedown', 'boolean', 'mouse down ?'),
    B('sensing_mousex', 'reporter', 'mouse x'),
    B('sensing_mousey', 'reporter', 'mouse y'),
    B('sensing_setdragmode', 'stack', 'set drag mode %DRAG_MODE', {DRAG_MODE: field(['draggable', 'not draggable'])}),
    B('sensing_loudness', 'reporter', 'loudness'),
    B('sensing_loud', 'boolean', 'loud ?', {}, {hidden: true}),
    B('sensing_online', 'boolean', 'online ?', {}, {hidden: true}),
    B('sensing_timer', 'reporter', 'timer'),
    B('sensing_resettimer', 'stack', 'reset timer'),
    B('sensing_of', 'reporter', '%PROPERTY of %OBJECT', {
        PROPERTY: field(PROPERTIES, {refs: ['variables']}),
        OBJECT: menu('sensing_of_object_menu', 'OBJECT', {refs: ['sprites'], special: ['_stage_'], def: '_stage_'})
    }),
    B('sensing_current', 'reporter', 'current %CURRENTMENU', {
        CURRENTMENU: field(['YEAR', 'MONTH', 'DATE', 'DAYOFWEEK', 'HOUR', 'MINUTE', 'SECOND'], {
            aliases: {'day of week': 'DAYOFWEEK'}
        })
    }),
    B('sensing_dayssince2000', 'reporter', 'days since 2000'),
    B('sensing_username', 'reporter', 'username'),

    // ---------------- Operators ----------------
    B('operator_add', 'reporter', '%NUM1 + %NUM2', {NUM1: num(''), NUM2: num('')}),
    B('operator_subtract', 'reporter', '%NUM1 - %NUM2', {NUM1: num(''), NUM2: num('')}),
    B('operator_multiply', 'reporter', ['%NUM1 * %NUM2', '%NUM1 × %NUM2'], {NUM1: num(''), NUM2: num('')}),
    B('operator_divide', 'reporter', ['%NUM1 / %NUM2', '%NUM1 ÷ %NUM2'], {NUM1: num(''), NUM2: num('')}),
    B('operator_random', 'reporter', 'pick random %FROM to %TO', {FROM: num(1), TO: num(10)}),
    B('operator_gt', 'boolean', '%OPERAND1 > %OPERAND2', {OPERAND1: text(''), OPERAND2: text('50')}),
    B('operator_lt', 'boolean', '%OPERAND1 < %OPERAND2', {OPERAND1: text(''), OPERAND2: text('50')}),
    B('operator_equals', 'boolean', '%OPERAND1 = %OPERAND2', {OPERAND1: text(''), OPERAND2: text('50')}),
    B('operator_and', 'boolean', '%OPERAND1 and %OPERAND2', {OPERAND1: bool(), OPERAND2: bool()}),
    B('operator_or', 'boolean', '%OPERAND1 or %OPERAND2', {OPERAND1: bool(), OPERAND2: bool()}),
    B('operator_not', 'boolean', 'not %OPERAND', {OPERAND: bool()}),
    B('operator_join', 'reporter', 'join %STRING1 %STRING2', {STRING1: text('apple '), STRING2: text('banana')}),
    B('operator_letter_of', 'reporter', 'letter %LETTER of %STRING', {LETTER: whole(1), STRING: text('apple')}),
    B('operator_length', 'reporter', 'length of %STRING', {STRING: text('apple')}),
    B('operator_contains', 'boolean', '%STRING1 contains %STRING2 ?', {STRING1: text('apple'), STRING2: text('a')}),
    B('operator_mod', 'reporter', '%NUM1 mod %NUM2', {NUM1: num(''), NUM2: num('')}),
    B('operator_round', 'reporter', 'round %NUM', {NUM: num('')}),
    B('operator_mathop', 'reporter', '%OPERATOR of %NUM', {OPERATOR: field(MATHOPS), NUM: num('')}),

    // ---------------- Variables ----------------
    B('data_setvariableto', 'stack', 'set %VARIABLE to %VALUE', {VARIABLE: variableField(), VALUE: text('0')}),
    B('data_changevariableby', 'stack', 'change %VARIABLE by %VALUE', {VARIABLE: variableField(), VALUE: num(1)}),
    B('data_showvariable', 'stack', 'show variable %VARIABLE', {VARIABLE: variableField()}),
    B('data_hidevariable', 'stack', 'hide variable %VARIABLE', {VARIABLE: variableField()}),

    // ---------------- Lists ----------------
    B('data_addtolist', 'stack', 'add %ITEM to %LIST', {ITEM: text('thing'), LIST: listField()}),
    B('data_deleteoflist', 'stack', 'delete %INDEX of %LIST', {INDEX: integer(1), LIST: listField()}),
    B('data_deletealloflist', 'stack', 'delete all of %LIST', {LIST: listField()}),
    B('data_insertatlist', 'stack', 'insert %ITEM at %INDEX of %LIST', {ITEM: text('thing'), INDEX: integer(1), LIST: listField()}),
    B('data_replaceitemoflist', 'stack', 'replace item %INDEX of %LIST with %ITEM', {INDEX: integer(1), LIST: listField(), ITEM: text('thing')}),
    B('data_itemoflist', 'reporter', 'item %INDEX of %LIST', {INDEX: integer(1), LIST: listField()}),
    B('data_itemnumoflist', 'reporter', 'item # of %ITEM in %LIST', {ITEM: text('thing'), LIST: listField()}),
    B('data_lengthoflist', 'reporter', 'length of %LIST', {LIST: listField()}),
    B('data_listcontainsitem', 'boolean', '%LIST contains %ITEM ?', {LIST: listField(), ITEM: text('thing')}),
    B('data_showlist', 'stack', 'show list %LIST', {LIST: listField()}),
    B('data_hidelist', 'stack', 'hide list %LIST', {LIST: listField()}),

    // ---------------- Pen extension ----------------
    B('pen_clear', 'stack', 'erase all', {}, {extension: 'pen'}),
    B('pen_stamp', 'stack', 'stamp', {}, {extension: 'pen'}),
    B('pen_penDown', 'stack', 'pen down', {}, {extension: 'pen'}),
    B('pen_penUp', 'stack', 'pen up', {}, {extension: 'pen'}),
    B('pen_setPenColorToColor', 'stack', 'set pen color to %COLOR', {COLOR: color('#0000ff')}, {extension: 'pen'}),
    B('pen_changePenColorParamBy', 'stack', 'change pen %COLOR_PARAM by %VALUE', {
        COLOR_PARAM: menu('pen_menu_colorParam', 'colorParam', {
            options: ['color', 'saturation', 'brightness', 'transparency'], def: 'color'
        }),
        VALUE: num(10)
    }, {extension: 'pen'}),
    B('pen_setPenColorParamTo', 'stack', 'set pen %COLOR_PARAM to %VALUE', {
        COLOR_PARAM: menu('pen_menu_colorParam', 'colorParam', {
            options: ['color', 'saturation', 'brightness', 'transparency'], def: 'color'
        }),
        VALUE: num(50)
    }, {extension: 'pen'}),
    B('pen_changePenSizeBy', 'stack', 'change pen size by %SIZE', {SIZE: num(1)}, {extension: 'pen'}),
    B('pen_setPenSizeTo', 'stack', 'set pen size to %SIZE', {SIZE: num(1)}, {extension: 'pen'})
];

export const BLOCKS_BY_OPCODE = new Map(BLOCKS.map(b => [b.opcode, b]));

/** Menu shadow opcodes that blocks in the catalog create. */
export const MENU_OPCODES = new Map();
for (const block of BLOCKS) {
    for (const arg of Object.values(block.args)) {
        if (arg.kind === 'menu') MENU_OPCODES.set(arg.menuOpcode, arg);
    }
}

/** Every opcode the DSL may write (blocks + menu shadows + variable/list reporters). */
export const ALLOWED_OPCODES = new Set([
    ...BLOCKS.map(b => b.opcode),
    ...MENU_OPCODES.keys(),
    'data_variable',
    'data_listcontents'
]);

/** Turns a DSL menu value into the stored value (handles 'mouse-pointer' -> '_mouse_' etc). */
export const toMenuValue = (spec, value) => {
    const lower = value.toLowerCase();
    if (SPECIAL[lower] && spec.special && spec.special.includes(SPECIAL[lower])) return SPECIAL[lower];
    return value;
};

/** Turns a stored menu value into DSL text. */
export const fromMenuValue = value => SPECIAL_REVERSE[value] || value;

/**
 * Splits a template into literal words and argument names.
 * 'go to x: %X y: %Y' -> ['go', 'to', 'x:', {arg: 'X'}, 'y:', {arg: 'Y'}]
 */
export const parseTemplate = template => template
    .split(/\s+/)
    .filter(Boolean)
    .map(part => {
        const m = /^%([A-Z][A-Z0-9_]*)$/.exec(part);
        return m ? {arg: m[1]} : part.toLowerCase();
    });

/** Lookup key for a template or a parsed line: literal words, with '%' for each argument. */
export const templateKey = parts => parts.map(p => (typeof p === 'string' ? p : '%')).join(' ');

/** key -> [{block, template parts}] for matching lines against the catalog. */
export const TEMPLATE_INDEX = new Map();
for (const block of BLOCKS) {
    if (block.internal) continue;
    for (const template of block.text) {
        const parts = parseTemplate(template);
        const key = templateKey(parts);
        if (!TEMPLATE_INDEX.has(key)) TEMPLATE_INDEX.set(key, []);
        TEMPLATE_INDEX.get(key).push({block, parts});
    }
}
// When several blocks share the same words ("[sqrt v] of (9)" vs "[x position v] of (Sprite v)"),
// try the strict ones first: a dropdown with fixed options rejects wrong values, an open one accepts anything.
const openDropdowns = block => Object.values(block.args)
    .filter(a => a.kind === 'field' && a.refs && a.refs.length).length;
for (const candidates of TEMPLATE_INDEX.values()) {
    candidates.sort((a, b) => openDropdowns(a.block) - openDropdowns(b.block));
}
