/**
 * The agent's tools. Each tool works on the turn's draft project; nothing reaches the child's
 * project until the turn is accepted (see session.js).
 *
 * A tool returns a plain object. Problems are returned as {ok: false, error} (not thrown), so the
 * model reads what went wrong and fixes it.
 */
import {
    projectMap, findReferences, readScripts, writeScripts, deleteScript
} from '@minidev/sb3-dsl';
import {addCostume, addPictureCostume, createSprite, readNotes, selectCostume, writeNotes} from './project-state.js';
import {nextFrame, parseFrameName, normalizeDirection, SPRITE_RULES} from './sprite-rules.js';

const SVG_HELP = 'A complete <svg> with width and height (at most 480x360; sprites usually 40-150 px), ' +
    'flat cartoon shapes (rect, circle, ellipse, path, polygon) and solid fills. No text, images, links or scripts.';

const str = description => ({type: 'string', description});

const PICTURE_HELP = 'A short description of the picture in English (what it is, colours, pose), for example ' +
    '"a smiling orange cat astronaut waving". A picture model draws it in MiniDev\'s cartoon style; ' +
    'the background is removed for sprites.';

/**
 * The costume a new costume of an existing sprite should match (its current one), so the picture model
 * keeps the same character: {data (SVG text or bytes), format}. Null for new sprites and backdrops.
 * @param {{json: object, assets: object}} state
 * @param {string} spriteName
 * @returns {{data: string|Uint8Array, format: string}|null}
 */
export const pictureReference = (state, spriteName) => {
    if (!spriteName || spriteName === 'Stage') return null;
    const target = state.json.targets.find(t => !t.isStage && t.name === spriteName);
    const costume = target && target.costumes[target.currentCostume || 0];
    const data = costume && state.assets[costume.md5ext];
    // The pivot and cell of the reference frame are kept for the new frame (sprite sheet rules).
    return data ? {
        data,
        format: costume.dataFormat,
        rotationCenterX: costume.rotationCenterX,
        rotationCenterY: costume.rotationCenterY,
        bitmapResolution: costume.bitmapResolution || 1,
        name: costume.name
    } : null;
};

const ROLES = ['character', 'object', 'effect', 'projectile'];
const roleOf = role => (ROLES.includes(role) ? role : 'character');

/** Frame name and place for a new costume of a sprite, from the sprite sheet rules. */
const frameFor = (state, spriteName, {role, action, direction}) => {
    const target = state.json.targets.find(t => !t.isStage && t.name === spriteName);
    const names = target ? target.costumes.map(c => c.name) : [];
    const shown = target && parseFrameName((target.costumes[target.currentCostume || 0] || {}).name);
    return nextFrame(names, {
        role: roleOf(role),
        entity: spriteName,
        action: action || 'idle',
        // A new pose of an existing character keeps its facing, unless asked otherwise.
        direction: direction || (shown ? shown.direction : SPRITE_RULES.defaultDirection)
    });
};

/** Tool calls that draw a picture, and what to draw (used to draw several pictures at the same time). */
export const pictureRequest = (call, state) => {
    if (!call.args || !call.args.picture) return null;
    const role = roleOf(call.args.role);
    if (call.name === 'create_sprite') return {description: String(call.args.picture), kind: 'sprite', reference: null, role};
    if (call.name === 'add_costume') {
        const kind = call.args.sprite === 'Stage' ? 'backdrop' : 'sprite';
        return {description: String(call.args.picture), kind, reference: pictureReference(state, call.args.sprite), role};
    }
    return null;
};

/**
 * Draws with the picture model when asked to (and available), else uses the SVG.
 * A picture started earlier for this tool call (drawn in parallel) is used when there is one.
 * @returns {Promise<{picture?: object, svg?: string, note?: string}>}
 */
const drawing = async ({picture, svg}, kind, ctx, reference, role) => {
    if (picture && ctx.makePicture) {
        try {
            const early = ctx.prefetched && ctx.prefetched.get(ctx.callId);
            const made = early ? await early : await ctx.makePicture(String(picture), kind, {reference, role: roleOf(role)});
            if (made instanceof Error) throw made;
            return {picture: made};
        } catch (e) {
            if (svg) return {svg, note: `the picture model failed (${e.message}); the SVG was used`};
            throw new Error(`the picture model failed (${e.message}). Draw it as SVG instead (svg argument).`);
        }
    }
    if (svg) return {svg};
    throw new Error(ctx.makePicture ? 'give a picture description or an svg' : 'give the costume as svg');
};
const object = (properties, required = Object.keys(properties)) => ({type: 'object', properties, required});

const REPLY = str('Optional. Your message to the child, in their language. Give it when this finishes the task and you do ' +
    'not need to see the result: if everything works, the turn ends here (no extra step).');

/**
 * Models sometimes use other names for arguments ("script" for "code", "target" for "sprite"). Accept the
 * usual ones instead of spending a whole step on an error.
 */
export const normalizeArgs = (name, args) => {
    const a = {...(args || {})};
    const pick = (to, from) => {
        if (a[to] !== undefined) return;
        const found = from.find(k => a[k] !== undefined);
        if (found) a[to] = a[found];
    };
    pick('sprite', ['target', 'sprite_name', 'spriteName', 'character']);
    pick('code', ['script', 'scripts', 'blocks', 'text', 'dsl', 'program']);
    if (name === 'replace_script' || name === 'delete_script') pick('script_id', ['scriptId', 'id']);
    return a;
};

/**
 * @typedef {object} ToolContext
 * @property {() => {json: object, assets: object}} getDraft
 * @property {(state: {json: object, assets: object}) => void} setDraft Marks the project as modified.
 * @property {(state: object, options: object) => Promise<object>} [run] Runs a project (createVmRunner).
 * @property {(event: object) => void} emit
 */

/** @type {Array<{name: string, description: string, parameters: object, modifies?: boolean, endsTurn?: boolean,
 *   run: (args: object, ctx: ToolContext) => object|Promise<object>}>} */
export const TOOLS = [
    {
        name: 'get_project_map',
        description: 'Overview of the current project: sprites, costumes, sounds, variables, messages and a one-line list of scripts with their ids. Also returns the project notes.',
        parameters: object({}),
        run: (args, ctx) => ({map: projectMap(ctx.getDraft().json), notes: readNotes(ctx.getDraft()) || '(none)'})
    },
    {
        name: 'read_scripts',
        description: 'All scripts of one sprite (or "Stage") as text, with their ids. Read a sprite\'s scripts before changing them.',
        parameters: object({sprite: str('Sprite name, or "Stage"')}),
        run: ({sprite}, ctx) => ({sprite, scripts: readScripts(ctx.getDraft().json, sprite)})
    },
    {
        name: 'find_references',
        description: 'Every place a variable, list, message (broadcast), sprite, costume, sound or backdrop name is used, and whether it is read/written or sent/received.',
        parameters: object({name: str('The exact name to look for')}),
        run: ({name}, ctx) => ({name, references: findReferences(ctx.getDraft().json, name)})
    },
    {
        name: 'add_scripts',
        description: 'Adds new scripts to a sprite (or "Stage"), written in the block language. Existing scripts are kept. Separate scripts with a blank line.',
        parameters: object({sprite: str('Sprite name, or "Stage"'), code: str('Scripts in the block language'), reply: REPLY}, ['sprite', 'code']),
        modifies: true,
        run: ({sprite, code}, ctx) => {
            if (typeof code !== 'string' || !code.trim()) return {ok: false, error: 'the "code" argument is missing: put the scripts in "code"'};
            const result = writeScripts(ctx.getDraft().json, sprite, code, {mode: 'append'});
            if (!result.ok) return {ok: false, errors: result.errors, hint: 'Fix the lines listed and call add_scripts again.'};
            ctx.setDraft({...ctx.getDraft(), json: result.project});
            if (ctx.log) ctx.log({type: 'added', sprite, ids: result.topLevelIds});
            return {ok: true, scriptIds: result.topLevelIds, created: summarizeCreated(result.created), ...splitWarnings(result.warnings)};
        }
    },
    {
        name: 'replace_script',
        description: 'Replaces one existing script (by id) with new code. Use it to fix or change a script; the rest of the sprite is kept.',
        parameters: object({
            sprite: str('Sprite name, or "Stage"'),
            script_id: str('The id shown by read_scripts or get_project_map'),
            code: str('The new script in the block language'),
            reply: REPLY
        }, ['sprite', 'script_id', 'code']),
        modifies: true,
        run: ({sprite, script_id: scriptId, code}, ctx) => {
            if (typeof code !== 'string' || !code.trim()) return {ok: false, error: 'the "code" argument is missing: put the new script in "code"'};
            const result = writeScripts(ctx.getDraft().json, sprite, code, {mode: 'replace', scriptId});
            if (!result.ok) return {ok: false, errors: result.errors};
            ctx.setDraft({...ctx.getDraft(), json: result.project});
            // Which old script the new one replaces: shown to the child before accepting.
            if (ctx.log) ctx.log({type: 'replaced', sprite, oldId: scriptId, ids: result.topLevelIds});
            return {ok: true, scriptIds: result.topLevelIds, created: summarizeCreated(result.created), ...splitWarnings(result.warnings)};
        }
    },
    {
        name: 'delete_script',
        description: 'Deletes one script by id. Only delete scripts you wrote, or when the child asked for it.',
        parameters: object({sprite: str('Sprite name, or "Stage"'), script_id: str('Script id')}),
        modifies: true,
        run: ({sprite, script_id: scriptId}, ctx) => {
            ctx.setDraft({...ctx.getDraft(), json: deleteScript(ctx.getDraft().json, sprite, scriptId)});
            if (ctx.log) ctx.log({type: 'removed', sprite, oldId: scriptId});
            return {ok: true};
        }
    },
    {
        name: 'create_sprite',
        description: 'Creates a new sprite with one costume: either a picture (drawn by a picture model, nicer) ' +
            `or an SVG you write. ${SVG_HELP}`,
        parameters: object({
            name: str('New sprite name (short, may be Vietnamese)'),
            picture: str(PICTURE_HELP),
            svg: str('The costume as SVG (use when no picture is wanted, or as a backup)'),
            role: {type: 'string', enum: ROLES, description: 'character (default), object, effect or projectile: sets the pivot'},
            action: str('The first frame\'s action, snake_case (default "idle")'),
            direction: {type: 'string', enum: SPRITE_RULES.directions, description: 'Facing; side view faces E (default)'},
            x: {type: 'number', description: 'Start x (-240 to 240)'},
            y: {type: 'number', description: 'Start y (-180 to 180)'}
        }, ['name']),
        modifies: true,
        drawing: true,
        run: async ({name, picture, svg, role, action, direction, x, y}, ctx) => {
            const made = await drawing({picture, svg}, 'sprite', ctx, null, role);
            const frame = frameFor({json: {targets: []}}, name, {role, action, direction: normalizeDirection(direction)});
            ctx.setDraft(createSprite(ctx.getDraft(), {
                name, ...made, costumeName: made.picture ? frame.name : undefined, x: Number(x) || 0, y: Number(y) || 0
            }));
            return {ok: true, sprite: name, costume: made.picture ? frame.name : name, drawnAs: made.picture ? 'picture' : 'svg', note: made.note};
        }
    },
    {
        name: 'add_costume',
        description: 'Adds a costume to a sprite, or a backdrop when sprite is "Stage": a picture (drawn by a picture ' +
            `model) or an SVG you write. ${SVG_HELP} SVG backdrops should be 480x360.`,
        parameters: object({
            sprite: str('Sprite name, or "Stage" for a backdrop'),
            name: str('Costume name (for pictures of a sprite it is set by the sprite sheet rules: char_tera_jump_S_02)'),
            picture: str(PICTURE_HELP),
            svg: str('The costume as SVG (use when no picture is wanted, or as a backup)'),
            role: {type: 'string', enum: ROLES, description: 'character (default), object, effect or projectile'},
            action: str('Action of this frame, snake_case: idle, walk, run, jump, wave, attack...'),
            direction: {type: 'string', enum: SPRITE_RULES.directions, description: 'Facing (default: same as the current costume)'},
            make_current: {type: 'boolean', description: 'Show it right away (for example a new backdrop the child asked for)'}
        }, ['sprite']),
        modifies: true,
        drawing: true,
        run: async ({sprite, name, picture, svg, role, action, direction, make_current: makeCurrent}, ctx) => {
            const isStage = sprite === 'Stage';
            // A new costume of an existing character is drawn from its current costume, to look the same.
            const made = await drawing({picture, svg}, isStage ? 'backdrop' : 'sprite', ctx,
                pictureReference(ctx.getDraft(), sprite), role);
            // Sprite sheet rules: frames are named and kept together by action and direction.
            const frame = isStage ?
                {name: name || `bg_${Date.now() % 100000}`, index: undefined} :
                frameFor(ctx.getDraft(), sprite, {role, action, direction: direction && normalizeDirection(direction)});
            const costumeName = made.picture ? frame.name : (name || frame.name);
            let next = made.picture ?
                addPictureCostume(ctx.getDraft(), sprite, costumeName, made.picture, {index: frame.index}) :
                addCostume(ctx.getDraft(), sprite, costumeName, made.svg);
            if (makeCurrent) next = selectCostume(next, sprite, costumeName);
            ctx.setDraft(next);
            return {ok: true, sprite, costume: costumeName, drawnAs: made.picture ? 'picture' : 'svg', note: made.note};
        }
    },
    {
        name: 'run_project',
        description: 'Runs the project (green flag) for some seconds and reports sprite positions, variables, lists, speech bubbles and a position timeline. Use it to check that your scripts work. You can press keys or click sprites during the run.',
        parameters: object({
            seconds: {type: 'number', description: 'How long to run, 1 to 10'},
            actions: {
                type: 'array',
                description: 'Optional inputs during the run',
                items: {
                    type: 'object',
                    properties: {
                        at: {type: 'number', description: 'Seconds after the green flag'},
                        key: str('Key to press, like "space", "left arrow", "a"'),
                        hold: {type: 'number', description: 'Seconds to hold the key'},
                        click: str('Sprite name to click (or "Stage")')
                    }
                }
            }
        }, ['seconds']),
        run: async ({seconds, actions}, ctx) => {
            if (!ctx.run) return {ok: false, error: 'running the project is not available here'};
            return {ok: true, report: await ctx.run(ctx.getDraft(), {seconds, actions})};
        }
    },
    {
        name: 'update_plan',
        description: 'Shows the child your plan as a checklist. Call it at the start of a task with several steps, and again as steps get done.',
        parameters: object({
            items: {
                type: 'array',
                items: {type: 'object', properties: {text: str('Step, in the child\'s language, short'), done: {type: 'boolean'}}, required: ['text', 'done']}
            }
        }),
        run: ({items}, ctx) => {
            ctx.emit({type: 'plan', items: normalizePlan(items)});
            return {ok: true};
        }
    },
    {
        name: 'save_project_notes',
        description: 'Replaces the project notes: short facts worth remembering for this project (game idea, rules, controls, the child\'s choices). They are saved inside the project file.',
        parameters: object({text: str('All notes (max 2000 characters)')}),
        modifies: true,
        run: ({text}, ctx) => {
            ctx.setDraft(writeNotes(ctx.getDraft(), String(text)));
            return {ok: true};
        }
    },
    {
        name: 'ask_user',
        description: 'Asks the child a question and ends your turn. Use it only when you cannot continue without an answer.',
        parameters: object({question: str('The question, in the child\'s language')}),
        endsTurn: true,
        run: ({question}, ctx) => {
            ctx.emit({type: 'question', question});
            return {ok: true, waitingForAnswer: true};
        }
    }
];

/** {warnings: to look at, fixed: slips corrected automatically (said once, so the model learns)}. */
const splitWarnings = (warnings = []) => {
    const out = {};
    const open = warnings.filter(w => !w.fixed);
    const fixed = warnings.filter(w => w.fixed).map(w => `line ${w.line}: ${w.message}`);
    if (open.length) out.warnings = open;
    if (fixed.length) out.fixed = fixed;
    return out;
};

/**
 * Models do not always follow the schema: accept plain strings and other common field names
 * ("step", "title", "task", "status": "done") so the child never sees "undefined".
 * @param {Array} items
 * @returns {Array<{text: string, done: boolean}>}
 */
export const normalizePlan = items => (Array.isArray(items) ? items : [])
    .map(i => {
        if (typeof i === 'string') return {text: i, done: false};
        if (!i || typeof i !== 'object') return null;
        const text = i.text || i.step || i.title || i.task || i.description || i.name || '';
        const done = i.done === true || /^(done|completed?|finished)$/i.test(String(i.status || ''));
        return text ? {text: String(text), done} : null;
    })
    .filter(Boolean);

const summarizeCreated = created => ({
    variables: (created.variables || []).map(v => v.name),
    lists: (created.lists || []).map(l => l.name),
    messages: (created.broadcasts || []).map(b => b.name)
});

export const READ_ONLY_TOOLS = new Set(['get_project_map', 'read_scripts', 'find_references', 'run_project', 'update_plan', 'ask_user']);

/** Without a picture model, drawing tools only take SVG. */
const withoutPicture = parameters => {
    const {picture, ...properties} = parameters.properties;
    return {...parameters, properties};
};

/** Tool definitions for the provider (without the run functions). */
export const toolDefinitions = ({readOnly = false, canRun = true, canDraw = false} = {}) => TOOLS
    .filter(t => !readOnly || READ_ONLY_TOOLS.has(t.name))
    .filter(t => canRun || t.name !== 'run_project')
    .map(({name, description, parameters, drawing: draws}) => ({
        name,
        description,
        parameters: draws && !canDraw ? withoutPicture(parameters) : parameters
    }));

export const getTool = name => TOOLS.find(t => t.name === name);
